import { z } from 'zod'
import { ApiError, appRequest } from '../lib/api.js'
import { needsPersonResult } from '../lib/person.js'
import { folderToSend } from '../lib/project-folder.js'
import { readSignups } from '../lib/signups.js'
import { bothLinks } from '../lib/two-links.js'
import { collectBuildFiles } from '../shared/build-folder.js'
import { gitDeployInfo } from '../shared/git-info.js'
import { goBackCommands, isLiveDeploy, newestPreview, previousProduction, type Deployment, type DeploymentList } from '../shared/site-history.js'
import { sendBuild } from '../shared/site-upload.js'
import { at } from '../shared/api-path.js'

const list = (projectId: string, limit: number) =>
  appRequest(at`/api/project/${projectId}/deployments?limit=${limit}`) as Promise<DeploymentList>
const one = (projectId: string, id: string) =>
  appRequest(at`/api/project/${projectId}/deployments/${id}`) as Promise<Deployment>
const goLive = (projectId: string, id: string, how: 'rollback' | 'promote') =>
  appRequest(at`/api/v1/projects/${projectId}/deployments/${id}/${how}`, { method: 'POST' }) as Promise<Record<string, unknown>>

const deploymentId = z.string().regex(/^dep[-_][\w-]+$/, 'A deployment id starts with dep-. blink_deployments lists them').optional()

/** The files the CLI would send from the same folder, held to the project. Paths of the skipped ones are said, never their contents. */
function filesOf(folder: string, project: string) {
  const { files, skipped } = collectBuildFiles(folder, project)
  if (files.length) return { files, skipped }
  throw new Error(`There is nothing to deploy in ${folder}.${skipped.length ? ` Never uploaded: ${skipped.slice(0, 5).join(', ')}.` : ' Build the app first.'}`)
}

/**
 * A finished site that waits for the user to choose a plan. Its build is stored, and paying puts it live by itself, so the
 * usual "call this tool again" would send it all once more.
 */
function readyToGoLive(error: unknown) {
  const asked = error instanceof ApiError && error.code === 'READY_TO_GO_LIVE' ? needsPersonResult(error) : null
  if (!asked) return null
  const { deployment_id, url, public_address } = (error as ApiError).body ?? {}
  return {
    status: 'ready_to_go_live', deployment_id, preview_url: url, public_address, ...asked,
    next: `Show the user the link and the preview now. The build is stored and goes live by itself once they are done: do not deploy it again. blink_needs_person_status${asked.needs_person.id ? ` with id "${asked.needs_person.id}"` : ''} says when. The site is then at public_address, and blink_deployments shows it as current_production.`,
  }
}

export const deployTools = {
  blink_deploy: {
    description: "Put a built site on Blink hosting: uploads a folder of the project on this computer, as `blink deploy` does. Build the app first. Without production it replaces the project's one preview, which only its members can open. A project started without an account has two links instead, one for anyone and one that claims it: say to the user what tell_the_user says. With production: true anyone can open the live address. When a live site needs a plan first, the build is stored and the answer is ready_to_go_live with one link for the user; it is no error, and nothing has to be deployed again. Never uploads .env files, dotfiles, .git or node_modules (`skipped` names them). A site Blink's safety check refuses answers SITE_REFUSED with a review number: tell the user what it says. If the call times out, look at blink_deployments before you deploy again.",
    inputSchema: z.strictObject({
      projectId: z.string(),
      folder: z.string().optional().describe('The build output, such as ./dist. Default: the only one of dist, build and out in the project'),
      production: z.boolean().optional().default(false).describe('true changes the live site'),
      name: z.string().optional().describe("Shown for this deployment. Default: the latest commit's subject"),
    }),
    execute: async (input: { projectId: string; folder?: string; production?: boolean; name?: string }) => {
      const { folder, project } = await folderToSend(input.folder)
      const { files, skipped } = filesOf(folder, project)
      const commit = await gitDeployInfo(folder)
      const told = { folder, files: files.length, ...(skipped.length && { skipped }) }
      let result
      try { result = await sendBuild(appRequest, input.projectId, files, { production: input.production === true, name: input.name ?? commit?.name, git: commit?.git }) } catch (error) {
        const waiting = readyToGoLive(error)
        if (!waiting) throw error
        return { ...waiting, ...told }
      }
      // Blink says so by the header that skips the notice: this project has no owner yet.
      const signup = result.open_without_notice ? readSignups()[input.projectId] : undefined
      return { ...result, ...(signup && !signup.claimed && bothLinks(signup, String(result.url))), ...told }
    },
  },
  blink_deployments: {
    description: 'List past deployments of the site, newest first: name, commit, status, whether Blink still has the files (files_kept). current_production is what the live address shows. With deploymentId, one deployment with its whole error.',
    inputSchema: z.strictObject({ projectId: z.string(), deploymentId, limit: z.number().int().min(1).max(100).optional().default(20) }),
    execute: async (input: { projectId: string; deploymentId?: string; limit?: number }) =>
      input.deploymentId ? one(input.projectId, input.deploymentId) : list(input.projectId, input.limit ?? 20),
  },
  blink_rollback: {
    description: 'Put an earlier production deployment live again, without a build: the one before the current, or deploymentId. Every visitor has it within a minute. Only the site goes back: the database and the backend stay as they are, and the backend goes back on its own with blink_backend_redeploy. Blink keeps the files of the last 10. For an older one nothing changes: rolled_back is false and `commands` deploy its code again.',
    inputSchema: z.strictObject({ projectId: z.string(), deploymentId }),
    execute: async ({ projectId, deploymentId: id }: { projectId: string; deploymentId?: string }) => {
      const named = id ? await one(projectId, id) : previousProduction(await list(projectId, 100))
      // A rollback in the list has no files of its own: it means the deployment it went back to.
      const deployment = named?.origin?.back_to ? await one(projectId, named.origin.back_to) : named
      if (!deployment) throw new Error('There is no earlier production deployment to go back to. blink_deployments lists them all.')
      if (!deployment.files_kept) return { rolled_back: false, deployment, commands: goBackCommands(deployment, projectId) }
      return { rolled_back: true, ...(await goLive(projectId, deployment.id, 'rollback')), deployment }
    },
  },
  blink_promote: {
    description: "Make the project's newest preview the live site, with the files as they are and without a build. The database and the backend stay as they are.",
    inputSchema: z.strictObject({ projectId: z.string(), deploymentId: deploymentId.describe('Default: the newest finished preview. No older one can be made live') }),
    execute: async ({ projectId, deploymentId: id }: { projectId: string; deploymentId?: string }) => {
      const deployment = id ? await one(projectId, id) : newestPreview(await list(projectId, 100))
      if (!deployment) throw new Error('There is no preview to make live. Send one with blink_deploy.')
      if (isLiveDeploy(deployment)) throw new Error(`${deployment.id} is a production deployment. Go back to it with blink_rollback.`)
      return { promoted: true, ...(await goLive(projectId, deployment.id, 'promote')), deployment }
    },
  },
}
