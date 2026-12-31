import { readFileSync } from 'node:fs'
import { blinkFile, savePrivate } from './private-file.js'

/**
 * Projects started without an account, in the file the CLI keeps them in (blink-sdk packages/cli/src/lib/signups.ts), so
 * the CLI and this server see the same ones. → https://blink.new/auth.md
 */
/** `note`: Blink's own words about the link. They are passed on as they come. */
export interface SharedLink { url: string; until: string; note?: string }
export interface Signup { project_id: string; api_key: string; claim_token: string; /** For the person, until the project ends or a newer one replaces it. */ claim_link: string; expires_at: string; claimed?: true; /** k…@gmail.com */ claimed_by?: string; /** When the key that came with the claim ends. */ key_ends_at?: string; /** After the claim: the link anyone may still open, and until when. */ shared_link?: SharedLink }

const file = () => blinkFile('signups.json')

export function readSignups(): Record<string, Signup> {
  try {
    return JSON.parse(readFileSync(file(), 'utf8'))
  } catch {
    return {}
  }
}

export function saveSignup(signup: Signup): void {
  savePrivate(file(), JSON.stringify({ ...readSignups(), [signup.project_id]: signup }, null, 2))
}

/** The project a request names, when it was started here without an account. */
export const signupFor = (path: string): Signup | undefined => Object.values(readSignups()).find((s) => path.includes(s.project_id))

const endOf = ({ claimed, expires_at, key_ends_at }: Signup): string | undefined => (claimed ? key_ends_at : expires_at)

/** Those whose key is not over by its date, the newest first. */
export const openSignups = (now = Date.now()): Signup[] => Object.values(readSignups())
  .filter((one) => { const end = endOf(one); return !end || Date.parse(end) > now })
  .sort((a, b) => Date.parse(b.expires_at) - Date.parse(a.expires_at))
