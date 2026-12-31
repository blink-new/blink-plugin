import type { SharedLink, Signup } from './signups.js'

/**
 * A project without an owner has two links, and an agent that hands over the wrong one gives the project away. So every answer
 * names both in words to repeat, the same ones as the CLI (packages/cli/src/lib/two-links.ts), on this computer's clock.
 */
const SHARE = 'Send this to anyone'
const CLAIM = 'Only for you: claim it'

/** For the person, on their own clock and with its zone. The exact moment stands beside it for the agent. */
export const localTime = (iso: string) => new Date(iso).toLocaleString('en-US', { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })

/** With what is left: "Jan 2, 2027, 9:15 PM PST (in 71 hours)". Rounded down, so nobody counts on time there isn't. */
export function deadline(iso: string, now = Date.now()): string {
  const minutes = Math.floor((Date.parse(iso) - now) / 60_000)
  if (minutes < 1) return `${localTime(iso)} (over)`
  const [count, unit] = minutes < 120 ? [minutes, 'minute'] : [Math.floor(minutes / 60), 'hour']
  return `${localTime(iso)} (in ${count} ${unit}${count === 1 ? '' : 's'})`
}

const claimWords = (signup: Signup) => `${CLAIM} before ${deadline(signup.expires_at)}, or Blink deletes the project: ${signup.claim_link}`

/** The link a person opens, and what the agent should say with it. */
export const claimLink = (signup: Signup) => ({
  url: signup.claim_link, project_ends_at: signup.expires_at,
  tell_the_user: `${claimWords(signup)}\nSign in there and the project is yours, with or without me working on. Whoever opens this link first can take the project, so keep it to yourself.`,
})

/** For the answer of a deploy, once something is there to look at. */
export const bothLinks = (signup: Signup, preview: string) => ({
  share: { url: preview, note: `For anyone. It opens after a short notice until ${deadline(signup.expires_at)}, also once somebody has claimed the project.` },
  claim: { url: signup.claim_link, project_ends_at: signup.expires_at, note: 'Only for the user. Whoever opens it first can take the project.' },
  tell_the_user: `${SHARE}: ${preview}\n${claimWords(signup)}`,
})

/** After the claim: the link that strangers still have, and until when. Nothing once it is over. */
export const stillShared = (link: SharedLink | undefined) =>
  (link && Date.parse(link.until) > Date.now() ? { shared_link: { ...link, note: `Anyone with this link can open the app until ${deadline(link.until)}. blink_project_shared_link closes it.` } } : {})
