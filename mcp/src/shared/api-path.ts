/** Nothing was changed. BAD_ID: an id would have led to another address than the one it is for, so nothing was sent. */
export class BadPath extends Error {
  constructor(message: string, readonly code: 'BAD_ID' | 'ADDRESS_MOVED' = 'BAD_ID') {
    super(message)
  }
}

/** A name a person chose (a schedule, a queue). It may hold a slash; an id never does. */
export class FreeName {
  constructor(readonly text: string) {}
}

type Part = string | number | FreeName | URLSearchParams | null | undefined

const decoded = (text: string): string => {
  try { return decodeURIComponent(text) } catch { return text }
}

/** `..` leads to the route above: deleting the variable `..` would delete the project. Encoding can't help, because `..` has nothing to encode. */
function segment(value: Part): string {
  const named = value instanceof FreeName
  const text = named ? value.text : String(value ?? '')
  const read = decoded(text).trim()
  if (!read || /^\.+$/.test(read) || /\p{Cc}/u.test(read) || (!named && /[/\\?#]/.test(read))) throw new BadPath(`${JSON.stringify(text)} is not an id Blink gives, so nothing was sent. Check the ids.`)
  return encodeURIComponent(text)
}

/** The one way to put a value into a path: at`/api/projects/${projectId}/secrets/${secretId}`. Behind a `?` it is encoded as a value. */
export function at(fixed: TemplateStringsArray, ...values: Part[]): string {
  return values.reduce<string>((path, value, i) => {
    const part = !path.includes('?') ? segment(value) : value instanceof URLSearchParams ? value.toString() : encodeURIComponent(String(value ?? ''))
    return path + part + fixed[i + 1]
  }, fixed[0])
}

/** The last check, on what is about to be sent: `fetch` must read the path as it is written here. */
export function mustLeadThere(path: string): void {
  const written = path.split(/[?#]/, 1)[0]
  const { origin, pathname } = new URL(path, 'https://blink.new')
  if (origin !== 'https://blink.new' || pathname !== written || written.slice(1).split('/').includes('')) throw new BadPath('An id in this request leads to another address than the one it is for, so nothing was sent. Check the ids.')
}

/** A change is never repeated somewhere else, so only a read follows a redirect. */
export const redirectFor = (method: string): 'follow' | 'manual' => (method === 'GET' || method === 'HEAD' ? 'follow' : 'manual')
export function mustNotMove(res: { status: number }): void {
  if (res.status >= 300 && res.status < 400) throw new BadPath(`Blink answered that this address has moved (HTTP ${res.status}). A change is not sent on to another address, so nothing was changed.`, 'ADDRESS_MOVED')
}

/** What to say when this server has no such route: blink.new answers with a page or nothing, core.blink.new with these words. */
export function missingRoute(status: number, text: string): string | undefined {
  if (status !== 404 && status !== 405) return undefined
  try { if (JSON.parse(text)?.error !== 'Route not found') return undefined } catch { /* not JSON, so no answer of a route */ }
  return `HTTP ${status}: Blink's server doesn't offer this yet, so this was not done. Try again after its next update.`
}
