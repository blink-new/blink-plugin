import { keyFromEnv } from './api.js'
import { fetchMe } from './me.js'
import { withPlanName } from './plans.js'
import { storedLogin } from './login.js'
import { opensOneProject, projectKeys, projectOfKey } from './project-keys.js'

const ONE_PROJECT = 'Such a key opens its own project and nothing else: give that id as projectId. For the whole workspace, or another project, the user signs in: call blink_login.'

/** The person, the workspace and the key. A key of the account belongs to no workspace. */
async function me(): Promise<Record<string, unknown>> {
  const answer = await fetchMe()
  return { ...answer, ...(answer.workspace && { workspace: withPlanName(answer.workspace, answer.workspace.plan) }) }
}

/** Whoever the tools act as: every kind of key they use, and what it opens. */
export async function whoAmI(): Promise<Record<string, unknown>> {
  const named = keyFromEnv()
  if (named && opensOneProject(named)) {
    const project = await projectOfKey(named)
    return { signed_in: false, key_source: 'BLINK_API_KEY of this MCP server', key_kind: 'one project', ...(project ? { projects: [project] } : { note: 'The key opens one project. It was not started on this computer, so this server does not know which: .blink/project.json in the project has its id.' }), next: ONE_PROJECT }
  }
  if (named) return { ...await me(), key_source: 'BLINK_API_KEY of this MCP server' }
  const own = await projectKeys()
  if (storedLogin()) return { ...await me(), key_source: 'login on this computer', ...(own.length && { projects_with_their_own_key: own }) }
  // Without any key at all this says how to get one.
  if (!own.length) return { ...await me() }
  return { signed_in: false, key_source: 'projects started on this computer without an account', key_kind: 'one project', projects: own, next: ONE_PROJECT }
}
