import { readFileSync, rmSync } from 'node:fs'
import { hostname } from 'node:os'
import { openRequest, ToolRefusal } from './api.js'
import type { SavedLogin } from './login.js'
import { blinkFile, savePrivate } from './private-file.js'

/**
 * Signing in from anywhere (RFC 8628): Blink gives a link and a code, the user opens the link in any browser, and this
 * server picks up the key. A login that was started waits in the file the CLI uses too (blink-sdk packages/cli/src/lib/login.ts),
 * so the next call, here or `blink login`, goes on with it.
 */

const GRANT = 'urn:ietf:params:oauth:grant-type:device_code'
/** Clients end a tool call after a minute. */
const MOST_SECONDS = 50
const file = () => blinkFile('login.json')

interface Started { device_code: string; url: string; code: string; expires_at: string; interval: number; workspace: string | null }
export type NewLogin = SavedLogin & { workspace_id: string; permissions?: string[] }
type Polled = { state: 'waiting' | 'refused' | 'over' } | { state: 'ready'; login: NewLogin }

function started(): Started | undefined {
  try {
    const login = JSON.parse(readFileSync(file(), 'utf8')) as Started
    return login.device_code && Date.parse(login.expires_at) > Date.now() ? login : undefined
  } catch {
    return undefined
  }
}

export const forgetStarted = (): void => rmSync(file(), { force: true })

async function start(workspace: string | null): Promise<Started> {
  const { status, reply } = await openRequest('/api/oauth/device', { client_id: 'blink-mcp', computer: hostname(), ...(workspace && { workspace }) })
  if (status !== 200 || !reply.device_code) throw new ToolRefusal('LOGIN_NOT_STARTED', reply.error_description ?? `The login could not be started (HTTP ${status}).`, 'Try again in a minute.')
  const login: Started = {
    device_code: reply.device_code, url: reply.verification_uri_complete, code: reply.user_code, interval: Number(reply.interval) || 3,
    expires_at: new Date(Date.now() + Number(reply.expires_in) * 1000).toISOString(), workspace,
  }
  savePrivate(file(), JSON.stringify(login, null, 2))
  return login
}

async function poll(login: Started): Promise<Polled> {
  // A lost connection or a busy server is no answer: the user may be typing the code at this moment.
  const { status, reply } = await openRequest('/api/oauth/token', new URLSearchParams({ grant_type: GRANT, device_code: login.device_code })).catch(() => ({ status: 503, reply: {} as any }))
  if (status === 200 && reply.access_token) {
    return { state: 'ready', login: { api_key: reply.access_token, workspace_id: reply.workspace_id, workspace_name: reply.workspace_name, email: reply.email, permissions: reply.permissions ?? [] } }
  }
  if (reply.error === 'access_denied') return { state: 'refused' }
  if (reply.error === 'expired_token') return { state: 'over' }
  if (reply.error === 'authorization_pending' || reply.error === 'slow_down' || status === 429 || status >= 500) return { state: 'waiting' }
  throw new ToolRefusal('LOGIN_FAILED', reply.error_description ?? `The login failed (HTTP ${status}).`, 'Call blink_login again.')
}

/** Said before anybody signs in: a login may more than a key made any other way, and the page is where that is chosen. */
const LOGIN_MAY = 'The login may buy, manage access and use connected accounts, unless that is switched off on the page. Keys made otherwise start without.'

const askUser = ({ url, code, expires_at }: Started) => ({
  signed_in: false as const,
  needs_person: { url, user_code: code, why: `Signing in needs a person. They open the page and type the code, which works once and for 10 minutes. ${LOGIN_MAY}`, expires_at },
  tell_the_user: `Please open ${url}, sign in and type the code ${code}. It works once and for 10 minutes. ${LOGIN_MAY}`,
  next: 'Show the user the link and the code now. Then call this tool again with the same input and waitSeconds: 50. It goes on with this login.',
})

/** The new login, or what to show the user. `workspace`: the one to choose on the page beforehand. */
export async function signIn(workspace: string | undefined, waitSeconds = 0): Promise<{ login: NewLogin } | { ask: ReturnType<typeof askUser> }> {
  const before = started()
  const wanted = workspace ?? before?.workspace ?? null
  let login = before && before.workspace === wanted ? before : await start(wanted)
  let answer = await poll(login)
  // The one that was waiting here is over: this call starts afresh.
  if (login === before && (answer.state === 'refused' || answer.state === 'over')) {
    login = await start(wanted)
    return { ask: askUser(login) }
  }
  const until = Date.now() + Math.min(waitSeconds, MOST_SECONDS) * 1000
  while (answer.state === 'waiting' && Date.now() + login.interval * 1000 <= until) {
    await new Promise((done) => setTimeout(done, login.interval * 1000))
    answer = await poll(login)
  }
  if (answer.state === 'waiting') return { ask: askUser(login) }
  forgetStarted()
  if (answer.state === 'ready') return { login: answer.login }
  throw new ToolRefusal(answer.state === 'refused' ? 'LOGIN_REFUSED' : 'LOGIN_OVER', answer.state === 'refused' ? 'The user said no, so nothing was signed in.' : 'Nobody signed in within 10 minutes.', 'Ask the user whether they want to sign in. Then call blink_login again for a new link.')
}
