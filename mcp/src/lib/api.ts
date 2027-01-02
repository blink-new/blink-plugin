import { CONSOLE_URL } from './console.js'
import { storedLogin } from './login.js'
import { openSignups, readSignups, signupFor, type Signup } from './signups.js'
import { at, missingRoute, mustLeadThere, mustNotMove, redirectFor } from '../shared/api-path.js'
import { keyHasEnded, keyProbe, onlyThisRefused, saysWhy } from '../shared/key-refused.js'

const APP_URL = process.env.BLINK_APP_URL ?? 'https://blink.new'
const API_URL = process.env.BLINK_APIS_URL ?? 'https://core.blink.new'

/** A client passes `${BLINK_API_KEY}` on as that very text when the variable is not set, which is no key either. */
export function keyFromEnv(): string | undefined {
  const key = process.env.BLINK_API_KEY?.trim()
  return key && !key.startsWith('${') ? key : undefined
}

/** BLINK_API_KEY always wins. Otherwise an unclaimed project opens to its own key only, and the rest to the account, when there is one. */
function getToken(path: string): string {
  const named = keyFromEnv()
  if (named) return named
  const login = storedLogin()
  const signup = signupFor(path)
  if (signup && (!login || !signup.claimed)) return signup.api_key
  if (login) return login
  const own = openSignups().map((one) => one.project_id)
  if (own.length) throw new ToolRefusal('LOGIN_NEEDED', `This needs a login, and there is none here. Nothing was sent. The projects started on this computer open with a key of their own, which does nothing else: ${own.slice(0, 5).join(', ')}.`, 'Give one of these ids as projectId, or ask the user to sign in: call blink_login.')
  throw new Error('Nobody is signed in, so nothing was sent. For a backend, an API or a live site ask the user to sign in first: call blink_login, which gives you a link and a code to show them, from any computer. '
    + 'For a database, sign-in and pictures, or when nobody answers, no account is needed: call blink_project_start, and the user claims the project later. '
    + `Without a person, set a workspace key (blnk_ak_...) from ${CONSOLE_URL}/api-keys as BLINK_API_KEY in this MCP server's env, and restart the server.`)
}

interface RequestOpts {
  method?: string
  body?: unknown
  headers?: Record<string, string>
  /** Files to upload, instead of a JSON body. */
  form?: FormData
}

// Blink's agent-error fields; an agent needs `code` and `retryable` to decide its next step, and `details` says what about.
const ENVELOPE_KEYS = ['code', 'hint', 'docs', 'retryable', 'request_id', 'fix', 'details', 'deployment_id'] as const

function envelopeLine(parsed: Record<string, unknown>): string {
  const fields = Object.fromEntries(ENVELOPE_KEYS.filter((k) => parsed[k] !== undefined).map((k) => [k, parsed[k]]))
  return 'code' in fields ? `\n${JSON.stringify(fields)}` : ''
}

/** A failed reply; `status` lets a caller tell a missing route (404) from a refusal, and `body` holds what the message leaves out. */
export class ApiError extends Error {
  constructor(readonly status: number, message: string, readonly body?: Record<string, unknown>) {
    super(message)
  }

  get code(): string | undefined {
    return typeof this.body?.code === 'string' ? this.body.code : undefined
  }
}

/** A tool that stopped by itself: nothing was sent. */
export class ToolRefusal extends Error {
  constructor(readonly code: string, message: string, readonly hint: string) {
    super(message)
  }
}

function jsonObject(text: string): Record<string, unknown> | undefined {
  try {
    const parsed: unknown = JSON.parse(text)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : undefined
  } catch {
    return undefined
  }
}

/** core's AI routes answer as OpenAI does, `{ error: { message, code } }`. The code goes where Blink's own errors have it. */
function envelopeOf(text: string): Record<string, unknown> | undefined {
  const parsed = jsonObject(text)
  const inner = parsed?.error
  if (!inner || typeof inner !== 'object') return parsed
  const { code, message } = inner as Record<string, unknown>
  return { ...parsed, ...(typeof code === 'string' && { code }), ...(typeof message === 'string' && { error: message, message }) }
}

/** The protection against bots in front of Blink asks some networks to prove a browser. No program can, whatever its key. */
function refuseBrowserCheck(res: Response, url: string): void {
  if (!['cf-mitigated', 'x-vercel-mitigated'].some((name) => res.headers.get(name) === 'challenge')) return
  throw new ToolRefusal('NETWORK_CHECKED', `${new URL(url).host} asked for a browser check, which this server can't pass. Blink's protection against bots does that to some networks, such as those in China. Nothing was done, and the key is fine.`, 'Tell the user to try again from another network.')
}

async function send(baseUrl: string, path: string, opts: RequestOpts = {}, authToken?: string): Promise<Response> {
  mustLeadThere(path)
  const token = authToken ?? getToken(path)
  const headers: Record<string, string> = { Authorization: `Bearer ${token}`, ...opts.headers }
  let body: string | FormData | undefined = opts.form
  if (opts.body) {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify(opts.body)
  }
  const method = opts.method ?? (body ? 'POST' : 'GET')
  const res = await fetch(`${baseUrl}${path}`, { method, headers, body, redirect: redirectFor(method) })
  refuseBrowserCheck(res, `${baseUrl}${path}`)
  if (method !== 'GET') mustNotMove(res)
  if (!res.ok) {
    const text = await res.text()
    const envelope = envelopeOf(text)
    throw new ApiError(res.status, describeFailure(res.status, envelope ? JSON.stringify(envelope) : text), envelope)
  }
  return res
}

const bodyOf = async (res: Response): Promise<unknown> => ((res.headers.get('content-type') ?? '').includes('application/json') ? res.json() : res.text())

const request = async (baseUrl: string, path: string, opts: RequestOpts = {}, authToken?: string): Promise<unknown> => bodyOf(await send(baseUrl, path, opts, authToken))

function describeFailure(status: number, text: string): string {
  const missing = missingRoute(status, text)
  if (missing) return missing
  let msg = `HTTP ${status}`
  try {
    const parsed = JSON.parse(text)
    const err = parsed.error ?? parsed.message
    const errStr = typeof err === 'string' ? err : (err ? JSON.stringify(err) : msg)
    // Append parsed.message if it contains more detail than the error code alone
    const detail = (parsed.message && parsed.message !== parsed.error) ? ` — ${parsed.message}` : ''
    // An envelope's `error` already folds in the hint and docs; the JSON line carries them once.
    msg = parsed.code ? (parsed.message ?? errStr) + envelopeLine(parsed) : errStr + detail
  } catch {}
  return msg
}

/** What a 401 about the key says. Another one is about somebody else's sign-in, such as "GitHub authorization expired". */
const aboutTheKey = (message: string) => /^(unauthori[sz]ed|authentication|authorization|invalid|user not found|HTTP 401)/i.test(message)

/**
 * Most routes of blink.new answer a key they don't take only "Unauthorized", also when it is paused, over, or on a network
 * its owner has to allow. /api/v1/me says which, with the page that helps, so a bare 401 is asked about there once.
 */
async function whyRefused(error: unknown, path: string, key: string): Promise<unknown> {
  const signup = Object.values(readSignups()).find((one) => one.api_key === key)
  if (signup && error instanceof ApiError && error.status === 401) return projectKeyRefused(error, path, signup)
  if (!(error instanceof ApiError) || error.status !== 401 || (error.code && error.code !== 'UNAUTHORIZED') || !key.startsWith('blnk_ak_') || path.startsWith('/api/v1/') || !aboutTheKey(error.message)) return error
  const why = await request(APP_URL, '/api/v1/me', {}, key).then(() => null, (e: unknown) => e)
  if (why === null) return new ApiError(401, `This key works, but Blink doesn't take a key for this request (${path.split('?')[0]}). It needs a person who is signed in at ${CONSOLE_URL}.`, error.body)
  return why instanceof ApiError && why.status === 401 && why.code && why.code !== 'UNAUTHORIZED' ? why : error
}

/** The key of one project got a 401. That can mean the key or only this request, so Blink is asked about the key once. */
async function projectKeyRefused(error: ApiError, path: string, { project_id, api_key, claimed }: Signup): Promise<ApiError> {
  if (saysWhy(error.code)) return error
  const probe = path === keyProbe(project_id) ? error : await request(APP_URL, keyProbe(project_id), {}, api_key).then(() => null, (e: unknown) => e)
  const told = (says: string, next: string) => new ApiError(401, `${says} ${next}`, { ...error.body, hint: next })
  if (!probe) return told(error.message.split('\n')[0].replace(/\.?$/, '.'), onlyThisRefused(path, 'blink_login'))
  if (!(probe instanceof ApiError) || probe.status !== 401) return error
  if (saysWhy(probe.code)) return probe
  if (!claimed) return told("Blink doesn't take the key of this project any more.", `Somebody may have claimed the project, or its 72 hours are over: call blink_project_claim with projectId "${project_id}".`)
  const { says, next } = keyHasEnded('blink_login', `${CONSOLE_URL}/api-keys`)
  return told(says, next)
}

/** The answer itself, for a route that sends a file with facts about it in its headers. `key`: for one that is not the key in use. */
export async function appAnswer(path: string, opts: RequestOpts = {}, key?: string): Promise<Response> {
  const token = key ?? getToken(path)
  try {
    return await send(APP_URL, path, opts, token)
  } catch (error) {
    throw await whyRefused(error, path, token)
  }
}

export const appRequest = async (path: string, opts: RequestOpts = {}, key?: string): Promise<unknown> => bodyOf(await appAnswer(path, opts, key))

/** The name Blink gives a file it sends. Letters, digits, dots, - and _ only, so it is never a path. */
export const fileNameIn = (res: Response): string | undefined => /filename="?([\w-][\w.-]*)"?/.exec(res.headers.get('content-disposition') ?? '')?.[1]

/** For the calls that need no key: starting a project without an account, and handing it over. Returns the reply as it is. */
export async function openRequest(path: string, body: Record<string, unknown> | URLSearchParams): Promise<{ status: number; reply: any }> {
  const form = body instanceof URLSearchParams
  const res = await fetch(`${APP_URL}${path}`, {
    method: 'POST', body: form ? body : JSON.stringify(body), headers: { 'x-blink-client': 'blink-mcp', ...(form ? {} : { 'Content-Type': 'application/json' }) },
  })
  refuseBrowserCheck(res, `${APP_URL}${path}`)
  return { status: res.status, reply: jsonObject(await res.text()) ?? {} }
}

/** Whether a person is done with what `needs_person` asked for. Sends no key: the key may be the very thing that is paused. */
export async function needsPersonStatus(id: string): Promise<'waiting' | 'done' | 'expired'> {
  // A lost connection or a busy server is no answer, so the caller goes on waiting.
  const res = await fetch(APP_URL + at`/api/v1/needs-person/${id}`, { headers: { 'x-blink-client': 'blink-mcp' } }).catch(() => null)
  if (!res || res.status >= 500 || res.status === 429) return 'waiting'
  const status = jsonObject(await res.text())?.status
  return status === 'done' || status === 'waiting' ? status : 'expired'
}

/** The answer itself, for a file or a header. */
export const resourcesFetch = (path: string, opts: RequestOpts = {}): Promise<Response> => send(API_URL, path, opts)

export function resourcesRequest(path: string, opts: RequestOpts = {}) {
  return request(API_URL, path, opts)
}

// A data space holds an app's database, users, files and backend; apps in one workspace can share one. Its id is the
// id of the app that created it. core.blink.new keeps data under that id and does not resolve it, so look it up here.
// The MCP server lives for the whole agent session and the app can connect or disconnect meanwhile
// (the console, `blink data-space`), so an answer is reused for 30 seconds at most, and not at all once a tool here changed it.
const DATA_SPACE_TTL_MS = 30_000
const dataSpaceCache = new Map<string, { id: Promise<string>; expiresAt: number }>()

/**
 * The data space id `projectId` uses. Only a 404 (a blink.new without data spaces) falls back to the project id; any
 * other failure throws, because a linked app's own id would reach its own empty storage.
 */
export function resolveDataSpaceId(projectId: string): Promise<string> {
  const cached = dataSpaceCache.get(projectId)
  if (cached && cached.expiresAt > Date.now()) return cached.id
  const id = lookupDataSpace(projectId)
  const entry = { id, expiresAt: Date.now() + DATA_SPACE_TTL_MS }
  dataSpaceCache.set(projectId, entry)
  id.catch(() => {
    if (dataSpaceCache.get(projectId) === entry) dataSpaceCache.delete(projectId)
  })
  return id
}

/** The app was connected or disconnected just now. */
export const forgetDataSpace = (projectId: string): void => { dataSpaceCache.delete(projectId) }

async function lookupDataSpace(projectId: string): Promise<string> {
  try {
    const res = await appRequest(at`/api/projects/${projectId}/data-space?only=id`) as any
    const id = res?.dataSpaceId
    if (!id || typeof id !== 'string') throw new Error(`Blink did not say which data space ${projectId} uses.`)
    return id
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return projectId
    throw error
  }
}

// core.blink.new's server-to-server credential per data space: the secret key, or a token that expires and dies with
// its API key or a rotation. So it is reused only until `expiresAt`, and a 401 gets a fresh one.
const secretKeyCache = new Map<string, Promise<{ key: string; expiresAt: number }>>()
const EXPIRY_MARGIN_MS = 5 * 60 * 1000

async function getSecretKey(dataSpaceId: string): Promise<string> {
  const held = secretKeyCache.get(dataSpaceId)
  const cached = held && (await held)
  if (cached && cached.expiresAt - EXPIRY_MARGIN_MS > Date.now()) return cached.key
  // Cached as a promise, so calls made together share one new token.
  if (secretKeyCache.get(dataSpaceId) === held) {
    const issued = issueSecretKey(dataSpaceId)
    secretKeyCache.set(dataSpaceId, issued)
    issued.catch(() => secretKeyCache.get(dataSpaceId) === issued && secretKeyCache.delete(dataSpaceId))
  }
  return (await secretKeyCache.get(dataSpaceId)!).key
}

// Drops only the key that was refused: a newer one another call is already fetching stays.
async function forgetSecretKey(dataSpaceId: string, refused: string): Promise<void> {
  const held = secretKeyCache.get(dataSpaceId)
  if (held && (await held).key === refused && secretKeyCache.get(dataSpaceId) === held) secretKeyCache.delete(dataSpaceId)
}

async function issueSecretKey(dataSpaceId: string): Promise<{ key: string; expiresAt: number }> {
  const res = await appRequest(at`/api/project/${dataSpaceId}/api-keys/reveal`, {
    method: 'POST',
    // Never the permanent key, which Blink shows once and which would be lost here.
    body: { type: 'secret', temporary: true },
  }) as any
  const key = res?.key
  if (!key || typeof key !== 'string') {
    throw new Error(`Could not obtain the secret key for ${dataSpaceId}. Check that the project is there: ${CONSOLE_URL}`)
  }
  return { key, expiresAt: res.expires_at ? Date.parse(res.expires_at) : Infinity }
}

// Makes a request to core.blink.new for the project's data space, with that data space's credential.
// `path` gets the data space id, which is another app's id when the project shares that app's data space.
export async function projectResourcesRequest(
  projectId: string,
  path: (dataSpaceId: string) => string,
  opts: RequestOpts = {},
): Promise<unknown> {
  const dataSpaceId = await resolveDataSpaceId(projectId)
  const send = (key: string) => request(API_URL, path(dataSpaceId), opts, key)
  const key = await getSecretKey(dataSpaceId)
  try {
    return await send(key)
  } catch (error) {
    // A 401 ran nothing, so sending again with a new credential cannot repeat an action.
    if (!(error instanceof ApiError && error.status === 401)) throw error
    await forgetSecretKey(dataSpaceId, key)
    return send(await getSecretKey(dataSpaceId))
  }
}

/** After another login: what was looked up with the one before must not open its projects any more. */
export function forgetKeys(): void {
  secretKeyCache.clear()
  dataSpaceCache.clear()
}

/** Blink's own API gets the project's credential. A signed link to the storage provider needs none, so it gets none. */
export async function projectCredentialHeader(projectId: string, url: string): Promise<Record<string, string>> {
  if (new URL(url).origin !== new URL(API_URL).origin) return {}
  return { Authorization: `Bearer ${await getSecretKey(await resolveDataSpaceId(projectId))}` }
}

export function getProjectId(): string {
  const id = process.env.BLINK_PROJECT_ID
  if (!id) throw new Error('BLINK_PROJECT_ID not set. Set it or use blink link.')
  return id
}
