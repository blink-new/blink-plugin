import { ApiError, appRequest } from './api.js'
import { storedLogin } from './login.js'
import { openSignups, type Signup } from './signups.js'
import { keyProbe, saysWhy } from '../shared/key-refused.js'

/** A key that opens one project alone: `blnk_tk_` before a person has claimed it, `blnk_rk_` afterwards. */
export const opensOneProject = (key: string): boolean => /^blnk_[tr]k_/.test(key)

export interface ProjectKey { project_id: string; claimed: boolean; claimed_by?: string; /** null: Blink could not be asked. */ works: boolean | null; /** Blink's code for a key it doesn't take, such as key_paused. */ why?: string; key_ends_at?: string; project_ends_at?: string }

const MOST = 20

/** Asked with the key itself: a file on this computer doesn't know that somebody ended it. */
const works = (signup: Signup): Promise<Pick<ProjectKey, 'works' | 'why'>> =>
  appRequest(keyProbe(signup.project_id), {}, signup.api_key).then(() => ({ works: true }), (error: unknown) => (
    error instanceof ApiError && error.status === 401 ? { works: false, ...(saysWhy(error.code) && { why: error.code }) } : { works: null }))

async function read(signup: Signup): Promise<ProjectKey> {
  const { project_id, claimed, claimed_by, expires_at, key_ends_at } = signup
  return { project_id, claimed: !!claimed, ...(claimed_by && { claimed_by }), ...await works(signup), ...(claimed ? key_ends_at && { key_ends_at } : { project_ends_at: expires_at }) }
}

/**
 * The projects started here without an account whose own key the tools use, the newest first. It is the rule of `getToken`: with a
 * login, a claimed project opens by the login.
 */
export async function projectKeys(): Promise<ProjectKey[]> {
  const login = storedLogin()
  return Promise.all(openSignups().filter((one) => !(login && one.claimed)).slice(0, MOST).map(read))
}

/** The project of a key that was named for this server, when it was started here. The key itself doesn't say. */
export async function projectOfKey(key: string): Promise<ProjectKey | undefined> {
  const signup = openSignups().find((one) => one.api_key === key)
  return signup && read(signup)
}
