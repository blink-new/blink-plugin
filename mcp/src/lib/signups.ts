import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

/**
 * Projects started without an account, in the file the CLI keeps them in (blink-sdk packages/cli/src/lib/signups.ts), so
 * the CLI and this server see the same ones. → https://blink.new/auth.md
 */
export interface Signup { project_id: string; api_key: string; claim_token: string; /** For the person, until the project ends or a newer one replaces it. */ claim_link: string; expires_at: string; claimed?: true; /** k…@gmail.com */ claimed_by?: string; /** When the key that came with the claim ends. */ key_ends_at?: string }

const file = () => join(homedir(), '.config', 'blink', 'signups.json')

export function readSignups(): Record<string, Signup> {
  try {
    return JSON.parse(readFileSync(file(), 'utf8'))
  } catch {
    return {}
  }
}

export function saveSignup(signup: Signup): void {
  mkdirSync(dirname(file()), { recursive: true, mode: 0o700 })
  const next = `${file()}.${process.pid}`
  writeFileSync(next, JSON.stringify({ ...readSignups(), [signup.project_id]: signup }, null, 2), { mode: 0o600 })
  renameSync(next, file())
}

/** The project a request names, when it was started here without an account. */
export const signupFor = (path: string): Signup | undefined => Object.values(readSignups()).find((s) => path.includes(s.project_id))
