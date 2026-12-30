/** What a deployment shipped and what sent it (auto-engineer `DeployOrigin`). Older rows have none. */
export interface DeployOrigin { source: 'cli' | 'builder'; production: boolean; label?: string; version_id?: string; commit?: string; branch?: string; /** On a rollback: the deployment the site went back to. */ back_to?: string }
export interface Deployment {
  id: string
  status: string
  url: string | null
  production?: boolean
  error_summary?: string | null
  /** The whole stored error, only when one deployment is read. */
  error?: string | null
  created_at: string
  finished_at?: string | null
  /** Blink still has this production deployment's files, so the site can go back to it without a build. */
  files_kept?: boolean
  origin: DeployOrigin | null
}
type Named = { id: string; source: 'cli' | 'builder' }
/**
 * `latest_production` is the last production deployment to finish, whichever page it is on. `current_production` is the
 * one whose files the site has: an earlier one after a rollback. A server from before rollbacks doesn't send it.
 */
export interface DeploymentList { deployments: Deployment[]; latest_production: Named | null; current_production?: Named | null }

export const isDeploymentId = (arg?: string) => /^dep[-_][\w-]+$/.test(arg ?? '')
export const isLiveDeploy = (d: Deployment) => !!(d.production ?? d.origin?.production)

/**
 * The production deployment from before the one the site shows. A second deploy of the same commit is not "before".
 * After a deploy that failed it is the current one itself: some of the failed one's files may be on the site.
 */
export function previousProduction({ deployments, latest_production, current_production = latest_production }: DeploymentList): Deployment | undefined {
  const time = (d: Deployment) => Date.parse(d.finished_at ?? d.created_at)
  const done = deployments.filter((d) => d.status === 'completed' && isLiveDeploy(d) && !d.origin?.back_to).sort((a, b) => time(b) - time(a))
  const lastChange = Math.max(...deployments.filter((d) => d.status === 'completed' && isLiveDeploy(d)).map(time))
  const current = done.find((d) => d.id === current_production?.id)
  if (!current) return undefined
  if (current.files_kept && deployments.some((d) => d.status === 'failed' && isLiveDeploy(d) && time(d) > lastChange)) return current
  const commit = current.origin?.commit
  return done.slice(done.indexOf(current) + 1).find((d) => !commit || d.origin?.commit !== commit)
}

/** The newest preview that finished. Every preview goes to one address, so no older one still has its files. */
export const newestPreview = ({ deployments }: DeploymentList) => deployments.find((d) => d.status !== 'failed' && !isLiveDeploy(d))

/** For a deployment whose files Blink no longer has: its code has to be deployed again. */
export function goBackCommands(d: Deployment, project?: string): string[] {
  if (d.origin?.source === 'builder') {
    const to = project ? ` ${project}` : ''
    return [d.origin.version_id ? `blink versions restore ${d.origin.version_id}${to}` : `blink versions list${to}`, `blink hosting update${to}`]
  }
  return [`git checkout ${d.origin?.commit?.slice(0, 12) ?? '<commit>'}`, 'npm run build', project ? `blink deploy ${project} ./dist --prod` : 'blink deploy --prod', 'git switch -']
}
