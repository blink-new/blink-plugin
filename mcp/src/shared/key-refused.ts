import { at } from './api-path.js'

/**
 * Where Blink says what became of a key of one project: `key_paused`, `key_expired`, `credential_pending_approval`. Many routes
 * answer a key only "Unauthorized", also when it is active and they just don't take it.
 */
export const keyProbe = (projectId: string): string => at`/api/v1/projects/${projectId}`

/** A 401 that already says why. */
export const saysWhy = (code: string | undefined): boolean => !!code && code !== 'UNAUTHORIZED'

/** Beside the refusal of one request, when the key itself works. `signIn`: how a person signs in here, a command or a tool. */
export const onlyThisRefused = (path: string, signIn: string): string =>
  `Blink refused only this request (${path.split('?')[0]}). The key of this project is still active and opens the rest of it, so go on there. Trying this again will not help. If it has to be done now, the owner signs in with ${signIn}.`

/** Blink knows no such key any more. It doesn't say why, so neither do we. */
export const keyHasEnded = (signIn: string, keysPage: string): { says: string; next: string } => ({
  says: 'The key of this project has ended: it was revoked, or it never existed.',
  next: `The owner signs in with ${signIn}, or sets BLINK_API_KEY to a key from ${keysPage}.`,
})
