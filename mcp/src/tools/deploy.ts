import { z } from 'zod'
import { ApiError, appRequest } from '../lib/api.js'
import { CONSOLE_URL } from '../lib/console.js'
import { needsPersonResult } from '../lib/person.js'
import { folderToSend } from '../lib/project-folder.js'
import { readSignups } from '../lib/signups.js'
import { bothLinks } from '../lib/two-links.js'
import { collectBuildFiles } from '../shared/build-folder.js'
import { gitDeployInfo } from '../shared/git-info.js'
import { goBackCommands, isLiveDeploy, newestPreview, previousProduction, type Deployment, type DeploymentList } from '../shared/site-history.js'
import { CANT_SAY, NEWEST_GOES_LIVE, onItsWay, PLAN_NEEDED_SINCE, stoppedBy, type GoLive } from '../shared/site-launch.js'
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
 * A finished site that waits for the user to choose a plan: good news with one link, never an error. Paying puts it live by
 * itself, so the usual "call this tool again" would only send it all once more. blink_go_live_status takes its place.
 */
function readyToGoLive(error: unknown, projectId: string) {
  const asked = error instanceof ApiError && error.code === 'READY_TO_GO_LIVE' ? needsPersonResult(error) : null
  if (!asked) return null
  const { error: news, name, deployment_id, url: preview, public_address } = (error as ApiError).body ?? {}
  return {
    status: 'ready_to_go_live', ...(name !== undefined && { name }), ...(deployment_id !== undefined && { deployment_id }), public_address, preview_url: preview, needs_person: asked.needs_person,
    // The news can name the page itself, for old versions that show nothing else.
    tell_the_user: `${news}${String(news).includes(asked.needs_person.url) ? '' : `\nGo live: ${asked.needs_person.url}`}\nLook at it first, as a member of the project: ${preview}`,
    next: `Show the user both links now. The site goes live by itself once they are done, so do not send it again. ${NEWEST_GOES_LIVE} Then call blink_go_live_status with projectId "${projectId}" and waitSeconds: 50.`,
  }
}

/** Runs what puts a site live. One that waits for a plan is an answer, not a failure. */
async function orReady<T>(projectId: string, run: () => Promise<T>) {
  try { return await run() } catch (error) {
    const ready = readyToGoLive(error, projectId)
    if (!ready) throw error
    return ready
  }
}

const POLL_MS = 3_000, MOST_SECONDS = 50
const stopped = (now: GoLive) => stoppedBy(now, { deploy: 'blink_deploy and production: true', support: `${CONSOLE_URL}/support` })

/** Only `state` says that it is done: `live` is filled too while an older version is public. */
function nextOf(now: GoLive): string {
  const stop = stopped(now)
  if (stop) return `${stop.says} Tell the user so. ${stop.next}`
  if (now.state === 'live') return 'It is live: tell the user the address in live.'
  if (now.state === 'empty') return 'Nothing was deployed yet. Send the build with blink_deploy.'
  if (now.state !== 'ready') return `${onItsWay(now)} Tell the user so, ask again in a moment, and do not send the build again.`
  const older = now.live ? ' Until then the address in live shows the older version.' : ''
  if (!now.needs_plan) return `The plan is there, and one click is left: the user opens the same link and presses "Go live". ${NEWEST_GOES_LIVE}${older}`
  return `The user has not chosen a plan yet. Ask again in a while, or go on with something else. Do not send the build again. ${NEWEST_GOES_LIVE}${older}`
}

/** A busy server or a lost connection (fetch throws a TypeError) says nothing about the site. */
function noAnswer(error: unknown): null {
  if (error instanceof TypeError || (error instanceof ApiError && (error.status >= 500 || error.status === 429))) return null
  throw error
}

/** Clients end a tool call after a minute, so it never waits longer than that. */
async function goLiveStatus(projectId: string, waitSeconds = 0) {
  const until = Date.now() + Math.min(waitSeconds, MOST_SECONDS) * 1000
  for (;;) {
    const answer = await (appRequest(at`/api/project/${projectId}/go-live`) as Promise<GoLive & { preview?: unknown }>).catch(noAnswer)
    const over = Date.now() + POLL_MS > until
    if (answer) {
      // `preview` stays out: its address carries a token that opens the members' preview, made for the console's own page.
      const { preview: _, ...now } = answer
      if (['live', 'empty'].includes(now.state) || stopped(now) || over) return { ...now, next: nextOf(now) }
    } else if (over) return { state: 'unknown', next: `${CANT_SAY} The link the user has stays good. Ask again in a minute, and do not send the build again.` }
    await new Promise((done) => setTimeout(done, POLL_MS))
  }
}

export const deployTools = {
  blink_deploy: {
    description: `Put a built site on Blink hosting: uploads a folder of the project on this computer, as \`blink deploy\` does. Build the app first. Without production it replaces the project's one preview, which only its members can open. A project started without an account has two links instead, one for anyone and one that claims it: say to the user what tell_the_user says. When the answer has a note, tell the user that too. With production: true it goes live for everyone, which needs the Starter plan or higher: tell the user what that costs before you use it on Free. Without the plan the build is stored and the answer is ready_to_go_live with one link for the user; it is no error, and nothing has to be deployed again. A site that was live on Free before ${PLAN_NEEDED_SINCE} stays live and is updated as before. Never uploads .env files, dotfiles, .git or node_modules (\`skipped\` names them). A site Blink's safety check refuses answers SITE_REFUSED with a review number: tell the user what it says. If the call times out, look at blink_deployments before you deploy again.`,
    inputSchema: z.strictObject({
      projectId: z.string(),
      folder: z.string().optional().describe('The build output, such as ./dist. Default: the only one of dist, build and out in the project'),
      production: z.boolean().optional().default(false).describe('true puts the site live for everyone (Starter plan or higher)'),
      name: z.string().optional().describe("Shown for this deployment. Default: the latest commit's subject"),
    }),
    execute: async (input: { projectId: string; folder?: string; production?: boolean; name?: string }) => {
      const { folder, project } = await folderToSend(input.folder)
      const { files, skipped } = filesOf(folder, project)
      const commit = await gitDeployInfo(folder)
      const told = { folder, files: files.length, ...(skipped.length && { skipped }) }
      const result = await orReady(input.projectId, () => sendBuild(appRequest, input.projectId, files, { production: input.production === true, name: input.name ?? commit?.name, git: commit?.git }))
      // Blink says so by the header that skips the notice: this project has no owner yet.
      const signup = result.open_without_notice ? readSignups()[input.projectId] : undefined
      return { ...result, ...(signup && !signup.claimed && bothLinks(signup, String(result.url))), ...told }
    },
  },
  blink_go_live_status: {
    description: 'Whether a site that waited for a plan is live now, and at which address. Call it after blink_deploy or blink_promote answered ready_to_go_live and you showed the user the link. Nothing is sent again.',
    inputSchema: z.strictObject({ projectId: z.string(), waitSeconds: z.number().min(0).max(MOST_SECONDS).optional().describe('How long to wait for the user') }),
    execute: async ({ projectId, waitSeconds }: { projectId: string; waitSeconds?: number }) => goLiveStatus(projectId, waitSeconds),
  },
  blink_deployments: {
    description: 'List past deployments of the site, newest first: name, commit, status, whether Blink still has the files (files_kept). current_production is what the live address shows. With deploymentId, one deployment with its whole error.',
    inputSchema: z.strictObject({ projectId: z.string(), deploymentId, limit: z.number().int().min(1).max(100).optional().default(20) }),
    execute: async (input: { projectId: string; deploymentId?: string; limit?: number }) =>
      input.deploymentId ? one(input.projectId, input.deploymentId) : list(input.projectId, input.limit ?? 20),
  },
  blink_rollback: {
    description: `Put an earlier production deployment live again, without a build: the one before the current, or deploymentId. Needs the Starter plan or higher, unless the site was live on Free before ${PLAN_NEEDED_SINCE}. Every visitor has it within a minute. Only the site goes back: the database and the backend stay as they are, and the backend goes back on its own with blink_backend_redeploy. Blink keeps the files of the last 10. For an older one nothing changes: rolled_back is false and \`commands\` deploy its code again.`,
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
    description: "Make the project's newest preview the live site, with the files as they are and without a build. The database and the backend stay as they are. Needs the Starter plan or higher: without it the answer is ready_to_go_live, as for blink_deploy.",
    inputSchema: z.strictObject({ projectId: z.string(), deploymentId: deploymentId.describe('Default: the newest finished preview. No older one can be made live') }),
    execute: async ({ projectId, deploymentId: id }: { projectId: string; deploymentId?: string }) => {
      const deployment = id ? await one(projectId, id) : newestPreview(await list(projectId, 100))
      if (!deployment) throw new Error('There is no preview to make live. Send one with blink_deploy.')
      if (isLiveDeploy(deployment)) throw new Error(`${deployment.id} is a production deployment. Go back to it with blink_rollback.`)
      const done = await orReady(projectId, () => goLive(projectId, deployment.id, 'promote'))
      return { promoted: done.status !== 'ready_to_go_live', ...done, deployment }
    },
  },
}
