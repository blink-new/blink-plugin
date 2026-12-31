/** From this day on a new live site needs a plan. The guides name it too, and site-launch.test.ts holds them to it. */
export const PLAN_NEEDED_SINCE = 'January 2, 2027'

/** The newest build is what goes live, also one sent after the link was given. */
export const NEWEST_GOES_LIVE = 'Until it is live, every new preview replaces the build that goes live.'

/** How a site stands on its way from the Free plan to its public address: `GET /api/project/{id}/go-live`. */
export interface GoLive {
  /**
   * `empty`: nothing was deployed yet. `ready`: a build waits for a plan, or for one click when `needs_plan` is false.
   * `confirming`: they paid, and the bank still confirms it. `going`: paid, and on its way. `live`: the address answers.
   */
  state: 'empty' | 'ready' | 'confirming' | 'going' | 'live'
  /** The public address. Filled too while an older version is live and the new one still waits, so only `state` says it is done. */
  live: string | null
  needs_plan: boolean
  /** A code, never a sentence: how the last try after the payment ended. */
  problem: string | null
}

export interface Stopped { status: number; code: string; says: string; next: string }

/**
 * What no waiting changes: somebody has to do something. Null for all else, which Blink tries again by itself.
 * `deploy`: the command or tool that sends the site once more. `support`: the page where a person writes to Blink.
 */
export function stoppedBy({ state, needs_plan, problem }: GoLive, { deploy, support }: { deploy: string; support: string }): Stopped | null {
  if (state === 'live' || needs_plan) return null
  if (problem === 'files_gone' || problem === 'not_found') return { status: 410, code: 'DEPLOYMENT_FILES_GONE', says: 'The plan is there, but the build that waited is gone.', next: `Send it once more with ${deploy}. It goes live at once.` }
  if (problem === 'refused' || problem === 'banned') return { status: 422, code: 'SITE_REFUSED', says: "The plan is there, but Blink's safety check stopped this site, so it is not live. A person at Blink is looking at it now.", next: `Don't deploy it again. The user can add something about the site at ${support}` }
  return null
}

/** Blink gave no answer (its own error, a lost connection). They may have paid already, so nobody hears that a plan is missing. */
export const CANT_SAY = "Blink can't say right now whether it is paid. The build is stored, and once it is paid the site goes live by itself."

/** What to say while it is on its way. */
export function onItsWay({ state, problem }: GoLive): string {
  if (state === 'confirming') return 'The payment is being confirmed. The site goes live by itself as soon as it is.'
  return problem ? "It is paid, but something went wrong on Blink's side. Blink keeps trying, and a person there looks at it." : 'It is paid, and the site is going live by itself.'
}
