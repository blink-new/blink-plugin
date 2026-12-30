import { ApiError, appRequest } from './api.js'
import { at } from '../shared/api-path.js'

/** Whether the site at the live address was last sent with `blink deploy --prod`; undefined when Blink could not say. */
async function sentFromTerminal(projectId: string): Promise<boolean | undefined> {
  try {
    const list = await appRequest(at`/api/project/${projectId}/deployments?limit=1`) as { latest_production?: { source: string } | null }
    return list.latest_production?.source === 'cli'
  } catch (error) {
    // Only a server without this route (a 404 with no code) or a failing one can't say. No key, no network and a refusal
    // with a code (no such project) are the answer to the whole call.
    if (error instanceof ApiError && (error.status >= 500 || !error.code)) return undefined
    throw error
  }
}

/** Turning hosting on publishes the Blink builder's version over whatever is at the live address, so it needs a yes. */
export async function refuseToReplaceSite(projectId: string, replaceDeployedSite?: boolean): Promise<void> {
  if (replaceDeployedSite) return
  const terminal = await sentFromTerminal(projectId)
  if (terminal === false) return
  throw new Error(`${terminal
    ? 'The site at the live address was last sent with `blink deploy --prod`.'
    : 'Blink could not tell whether the live site was sent with `blink deploy --prod`.'} This call would replace it with the version saved in the Blink builder. Nothing was changed. A site from \`blink deploy --prod\` is live already and needs no activation. If the user wants the builder's version instead, call again with replaceDeployedSite: true.`)
}
