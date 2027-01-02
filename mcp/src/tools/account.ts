import { z } from 'zod'
import { ApiError, appRequest, forgetKeys, keyFromEnv, ToolRefusal } from '../lib/api.js'
import { confirmed, confirmInput } from '../lib/confirm.js'
import { CONSOLE_URL } from '../lib/console.js'
import { signIn } from '../lib/device-login.js'
import { currentLogin, forgetLogin } from '../lib/login.js'
import { fetchMe, refuseWithNamedKey, workWith } from '../lib/me.js'
import { whoAmI } from '../lib/whoami.js'
import { askWhetherDone, personDoes } from '../lib/person.js'
import { at } from '../shared/api-path.js'

/** Shared with blink_workspace_switch: a login to one workspace, from the link to the saved key. The key never leaves this server. */
export async function logIn(workspaceId: string | undefined, waitSeconds?: number) {
  const result = await signIn(workspaceId, waitSeconds)
  if ('ask' in result) return result.ask
  const { permissions = [], ...login } = result.login
  await workWith(login)
  return {
    signed_in: true, email: login.email, workspace: { id: login.workspace_id, name: login.workspace_name }, permissions,
    note: 'Every tool works with this login now, and so does the Blink CLI on this computer.',
  }
}

/** False: Blink did not end it, because it is no login or because it was gone already. */
async function endKey(key: string): Promise<boolean> {
  try {
    return (await appRequest('/api/v1/me/key', { method: 'DELETE' }, key) as { ended: boolean }).ended
  } catch (error) {
    if (error instanceof ApiError && (error.status === 401 || error.status === 404)) return false
    throw error
  }
}

const PROFILE = ['name', 'username', 'bio', 'location', 'website', 'photo_url'] as const
const profile = {
  name: z.string().min(1).optional(),
  username: z.string().min(1).optional().describe('A short name, unique on Blink'),
  bio: z.string().optional(), location: z.string().optional(), website: z.string().optional(),
  photo_url: z.string().optional().describe('A picture at Blink, Google or GitHub'),
}
/** Those a person sets in Settings. The rest of what is stored is Blink's own. */
const preferences = {
  theme: z.enum(['light', 'dark', 'system']).optional(),
  completion_sound: z.enum(['never', 'first_generation', 'always']).optional(),
  follow_up_suggestions: z.boolean().optional(), wrap_long_lines: z.boolean().optional(), deployment_email_notifications: z.boolean().optional(),
}
/** Blink answers with the whole account; only the profile leaves this server. */
const pick = (from: Record<string, unknown>, names: readonly string[]) => Object.fromEntries(names.map((name) => [name, from[name] ?? null]))

async function readAccount() {
  const { person } = await fetchMe(undefined, '?include=preferences')
  return { id: person.id, email: person.email, ...pick(person, PROFILE), preferences: pick((person.preferences ?? {}) as Record<string, unknown>, Object.keys(preferences)) }
}

async function updateAccount({ preferences: chosen, ...changes }: Record<string, any>) {
  if (!Object.keys(changes).length && !Object.keys(chosen ?? {}).length) throw new ToolRefusal('NOTHING_TO_CHANGE', 'Nothing was named to change.', 'Send a field of the profile, or preferences.')
  const { person: { id } } = await fetchMe()
  // "" empties a field, which Blink writes as null.
  const body = Object.fromEntries(Object.entries(changes).map(([name, value]) => [name, value || null]))
  if (Object.keys(body).length) await appRequest(at`/api/users/${id}`, { method: 'PATCH', body })
  if (Object.keys(chosen ?? {}).length) await appRequest('/api/users/preferences', { method: 'PUT', body: { userId: id, preferences: chosen } })
  return readAccount()
}

interface ConnectedApp { id: string; app: { name: string; host: string | null }; workspace: { id: string; name: string } }
const connectedApps = async () => (await appRequest('/api/oauth/connections') as { connections: ConnectedApp[] }).connections

export const accountTools = {
  blink_needs_person_status: {
    description: 'Whether the user has finished the step another tool asked for with needs_person. Show them the link first, then call this. It can wait up to 50 seconds for them.',
    inputSchema: z.strictObject({
      id: z.string().describe('needs_person.id'),
      waitSeconds: z.number().min(0).max(50).optional().describe('How long to wait for the user before answering'),
    }),
    execute: async ({ id, waitSeconds }: { id: string; waitSeconds?: number }) => askWhetherDone(id, waitSeconds),
  },
  blink_login: {
    description: 'Sign in to the user\'s Blink account, from any computer or cloud. The first call returns a link and a code. End your turn with a message that holds both: the user does not see this answer, and maybe not what you write before another call. When they answer, call it again, and it goes on with the same login. No account yet? They can make one on that page, or use blink_project_start without one.',
    inputSchema: z.strictObject({
      workspaceId: z.string().optional().describe('The workspace to sign in to, when the user named one'),
      waitSeconds: z.number().min(0).max(50).optional().describe('Only when a message that ended your turn gave the user the link: how long to wait for them'),
    }),
    execute: async ({ workspaceId, waitSeconds }: { workspaceId?: string; waitSeconds?: number }) => {
      refuseWithNamedKey('no login was started')
      return logIn(workspaceId, waitSeconds)
    },
  },
  blink_logout: {
    description: 'Sign out: ends the key of the login in use, everywhere, and forgets it on this computer. The Blink CLI here is signed out too.',
    inputSchema: z.strictObject({}),
    execute: async () => {
      const login = currentLogin()
      if (!login) return { signed_out: false, note: keyFromEnv() ? 'There is no login here. BLINK_API_KEY is set for this MCP server, and it goes on working.' : 'You were not signed in.' }
      const ended = await endKey(login.api_key)
      forgetLogin(login.api_key)
      forgetKeys()
      return { signed_out: true, key_ended: ended, ...(!ended && { note: 'The key was made by hand, or was gone already, so it was only forgotten here. blink_api_key_delete ends one for good.' }), ...(keyFromEnv() && { warning: 'BLINK_API_KEY is still set for this MCP server, so tools go on with that key.' }) }
    },
  },
  blink_whoami: {
    description: 'Who the key in use acts as: person, workspace, plan, role, and whether it may buy (buy), manage keys, people and access (admin) and use the connected accounts (accounts). from_before: the key was made without permissions, so it may do more than they say. Without a login: the projects started here without an account, each with its own key, which opens that project alone (works: whether Blink takes it now)',
    inputSchema: z.strictObject({}),
    execute: whoAmI,
  },
  blink_account_get: {
    description: "The user's profile and preferences",
    inputSchema: z.strictObject({}),
    execute: readAccount,
  },
  blink_account_update: {
    description: "Change the user's profile or preferences. They are the same in every workspace, so the key in use needs the permission admin. An empty text empties a field.",
    inputSchema: z.strictObject({ ...profile, preferences: z.strictObject(preferences).optional() }),
    execute: updateAccount,
  },
  blink_account_delete: {
    description: 'Only the user can delete their account, signed in. Deletes nothing: returns the page that says what goes with it, where they confirm it. Afterwards the key in use opens nothing.',
    inputSchema: z.strictObject({}),
    execute: async () => personDoes(() => appRequest('/api/v1/me', { method: 'DELETE' }), 'From then on the key in use opens nothing, so stop working with it.'),
  },
  blink_ai_app_allow: {
    description: 'Let an app run AI at the user\'s cost. No key can say yes, so this returns the app\'s own page, where the user sees who asks and chooses the monthly limit.',
    inputSchema: z.strictObject({ link: z.string().url().describe(`The whole address the app sends its users to: ${CONSOLE_URL}/auth?callback_url=...`) }),
    execute: async ({ link }: { link: string }) =>
      personDoes(() => appRequest('/api/ai-gateway/apps', { body: { request: new URL(link).search.slice(1) } }), 'The app then goes on by itself: there is nothing to call again.'),
  },
  blink_connected_apps: {
    description: 'Apps such as Claude that the user let into this workspace',
    inputSchema: z.strictObject({}),
    execute: async () => ({ apps: await connectedApps() }),
  },
  blink_connected_app_disconnect: {
    description: 'End what a connected app may do in this workspace',
    inputSchema: z.strictObject({ id: z.string().describe('From blink_connected_apps'), ...confirmInput }),
    execute: async ({ id, confirm }: { id: string; confirm?: boolean }) => {
      const one = (await connectedApps()).find((app) => app.id === id)
      if (!one) throw new ToolRefusal('APP_NOT_FOUND', `No connected app has the id ${id} in this workspace.`, 'blink_connected_apps lists them.')
      confirmed(`${one.app.name} can no longer work in ${one.workspace.name}, from now on. It can ask again.`, { confirm })
      await appRequest(at`/api/oauth/connections/${id}`, { method: 'DELETE' })
      return { disconnected: true, id }
    },
  },
}
