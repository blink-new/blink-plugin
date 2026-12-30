import { z } from 'zod'
import { ApiError, appRequest, forgetKeys, keyFromEnv } from '../lib/api.js'
import { signIn } from '../lib/device-login.js'
import { currentLogin, forgetLogin } from '../lib/login.js'
import { fetchMe, refuseWithNamedKey, workWith } from '../lib/me.js'
import { askWhetherDone } from '../lib/person.js'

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

export const accountTools = {
  blink_needs_person_status: {
    description: 'Whether the user has finished the step another tool asked for with needs_person. Show them the link first, then call this. It can wait up to 50 seconds for them.',
    inputSchema: z.object({
      id: z.string().describe('needs_person.id'),
      waitSeconds: z.number().min(0).max(50).optional().describe('How long to wait for the user before answering'),
    }),
    execute: async ({ id, waitSeconds }: { id: string; waitSeconds?: number }) => askWhetherDone(id, waitSeconds),
  },
  blink_login: {
    description: 'Sign in to the user\'s Blink account, from any computer or cloud. The first call returns a link and a code: show both to the user, then call it again with waitSeconds, and it goes on with the same login. No account yet? They can make one on that page, or use blink_project_start without one.',
    inputSchema: z.object({
      workspaceId: z.string().optional().describe('The workspace to sign in to, when the user named one'),
      waitSeconds: z.number().min(0).max(50).optional().describe('Only after you showed the link: how long to wait for the user'),
    }),
    execute: async ({ workspaceId, waitSeconds }: { workspaceId?: string; waitSeconds?: number }) => {
      refuseWithNamedKey('no login was started')
      return logIn(workspaceId, waitSeconds)
    },
  },
  blink_logout: {
    description: 'Sign out: ends the key of the login in use, everywhere, and forgets it on this computer. The Blink CLI here is signed out too.',
    inputSchema: z.object({}),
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
    description: 'Who the key in use acts as: person, workspace, plan, role, and whether it may buy (buy) and manage keys, people and access (admin)',
    inputSchema: z.object({}),
    execute: async () => ({ ...await fetchMe(), key_source: keyFromEnv() ? 'BLINK_API_KEY of this MCP server' : 'login on this computer' }),
  },
}
