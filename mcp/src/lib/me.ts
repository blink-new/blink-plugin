import { appRequest, forgetKeys, keyFromEnv, ToolRefusal } from './api.js'
import { currentLogin, useLogin, type SavedLogin } from './login.js'

/** GET /api/v1/me: the person a key acts as, its workspace, and what it may do. */
export interface Me {
  person: { id: string; email: string; name: string | null; [field: string]: unknown }
  workspace: { id: string; name: string; plan: string; role: string }
  key: { id: string; name: string; permissions: string[]; /** Made without permissions, so it may do more than they say. */ from_before?: boolean; expires_at: string | null }
}

/** `key`: a saved login that is not the one in use. */
export const fetchMe = (key?: string, query = ''): Promise<Me> => appRequest('/api/v1/me' + query, {}, key) as Promise<Me>

export const loginOf = (api_key: string, me: Me) => ({ api_key, workspace_id: me.workspace.id, workspace_name: me.workspace.name, email: me.person.email })

/** A key in this server's own settings wins over every login, so signing in or switching would change nothing. */
export function refuseWithNamedKey(what: string): void {
  if (!keyFromEnv()) return
  throw new ToolRefusal('KEY_IS_SET', `BLINK_API_KEY is set for this MCP server and wins over a login, so ${what}.`, 'Ask the user to take BLINK_API_KEY out of this MCP server\'s env and to restart it, then call this tool again.')
}

/** Everything after this call works with that login. */
export async function workWith(login: SavedLogin & { workspace_id: string }): Promise<void> {
  const before = currentLogin()
  // A key without its workspace beside it is asked about first, or the new login would take its place.
  if (before && !before.workspace_id) {
    const me = await fetchMe(before.api_key).catch(() => null)
    if (me?.workspace) useLogin(loginOf(before.api_key, me))
  }
  useLogin(login)
  forgetKeys()
}
