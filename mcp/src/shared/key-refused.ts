import { at } from './api-path.js'

/** What a 401 to a key of one project means, once Blink was asked about the key itself. */
export type ProjectKeyState = 'works' | 'revoked' | 'ended' | 'refused'

/** Every such key may read this of its project, before the claim and after it, so the answer is about the key alone. */
export const keyProbe = (projectId: string): string => at`/api/projects/${projectId}/data-space?only=id`

/** `code`: of the 401 to the probe. Only Blink's own word makes it "revoked": a date that is not over proves nothing. */
export const stateOfRefused = (code: string | undefined, endsAt: string | undefined, now = Date.now()): ProjectKeyState =>
  code === 'KEY_REVOKED' ? 'revoked' : endsAt && Date.parse(endsAt) <= now ? 'ended' : 'refused'

interface Asked { /** The address that was refused. */ path: string; endsAt?: string; /** How a person signs in here: a command or a tool. */ signIn: string; /** The page with the workspace's keys. */ keys: string }

export function aboutProjectKey(state: ProjectKeyState, { path, endsAt, signIn, keys }: Asked): { says: string; next: string } {
  const again = `The owner signs in with ${signIn}, or sets BLINK_API_KEY to a key from ${keys}.`
  if (state === 'works') return { says: `Blink refused this project's key for ${path.split('?')[0]}.`, next: `The key itself is still active and opens the rest of the project, so go on there. Trying this again will not help. If it has to be done now, the owner signs in with ${signIn}.` }
  if (state === 'revoked') return { says: 'The owner revoked the key of this project.', next: again }
  const day = endsAt && new Date(endsAt).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })
  if (state === 'ended') return { says: `The key of this project ended on ${day}. It lasts 30 days from the claim.`, next: again }
  return { says: "Blink doesn't take the key of this project any more.", next: `${day ? `It was made to last until ${day}. ` : ''}The owner sees at ${keys} what became of it. ${again}` }
}
