import { appendFileSync, chmodSync, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { at } from '../shared/api-path.js'

/**
 * A whole project in one folder: database, files, people, settings, the live site and the code. Every part is read over a
 * route of its own and straight onto this computer, so no copy of it lies anywhere else. `export.json` in the folder says
 * how far it came: the same call again goes on there. The CLI has the same file (blink-sdk packages/cli/src/lib/project-export.ts):
 * change both together.
 */

export const PARTS = ['settings', 'people', 'database', 'files', 'site', 'backend', 'source'] as const
export type PartName = (typeof PARTS)[number]
/** `none`: the project has no such thing. `skipped`: files that could not be kept, by name. */
export interface Part { status: 'done' | 'none' | 'left_out' | 'failed'; count?: number; bytes?: number; as_of?: string; reason?: string; skipped?: string[]; /** Only a person can open this part: the page that does it. */ needs_person?: { url: string; why?: string } }
export interface Export { project_id: string; started_at: string; finished_at?: string; /** Where a part that takes several goes stands. */ database_export?: string; people?: { cursor: string; count: number }; source_ref?: string; parts: Partial<Record<PartName, Part>> }

/** How the caller reaches Blink. An error has the `status` and `code` of the refusal. */
export interface Blink {
  json(path: string, body?: object): Promise<any>
  answer(path: string): Promise<Response>
  /** core.blink.new, about the project's files. */
  storage(what: string): Promise<any>
  /** What a link to a stored file needs besides itself. */
  headersFor(url: string): Promise<Record<string, string>>
  /** The whole database into `part`, going on from where that ends. */
  database(link: () => Promise<Link>, part: string, bytes: number): Promise<void>
}
export interface Link { url: string; grant: string; expires_at: string }
export interface ExportOptions { projectId: string; out: string; without?: readonly PartName[]; /** Which part is next. */ tell?: (part: PartName) => void }
interface Work { blink: Blink; projectId: string; out: string; state: Export; save: () => void }

export class ExportFolderError extends Error {
  constructor(message: string, readonly hint: string) { super(message) }
}

const AT_ONCE = 8, TRIES = 3

const codeOf = (error: unknown) => (error as { code?: string }).code ?? ''
/** The CLI's error has it by itself, the MCP server's in the answer it came from. */
function personIn(error: unknown): Pick<Part, 'needs_person'> {
  const { needsPerson, body } = error as { needsPerson?: { url: string; why?: string }; body?: { needs_person?: { url: string; why?: string } } }, found = needsPerson ?? body?.needs_person
  return found ? { needs_person: { url: found.url, ...(found.why && { why: found.why }) } } : {}
}
const statusOf = (error: unknown) => (error as { status?: number }).status
/** What Blink answers when a project has no such part. A route that isn't there at all has no code. */
const NOTHING = ['DATABASE_NOT_FOUND', 'DEPLOY_NOT_FOUND', 'NO_SOURCE_YET', 'DATA_SPACE_NOT_AN_APP']

// ─── Files on this computer ────────────────────────────────────────────────

const sizeOf = (file: string) => statSync(file, { throwIfNoEntry: false })?.size
/** Where a path of the project goes, or null when it would leave the folder, or make a .git folder whose settings git would obey. */
function placeOf(folder: string, name: string): string | null {
  const to = path.resolve(folder, name)
  return to.startsWith(path.resolve(folder) + path.sep) && !/(^|[\\/])\.git([\\/]|$)/i.test(name) ? to : null
}
/** Only this user can read what is written: it holds other people's data. */
function write(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
  writeFileSync(`${file}.part`, text, { mode: 0o600 })
  renameSync(`${file}.part`, file)
}
const writeJson = (file: string, value: unknown) => write(file, `${JSON.stringify(value, null, 2)}\n`)

async function keep(answer: Response, file: string, bytes?: number): Promise<number> {
  if (!answer.ok || !answer.body) throw Object.assign(new Error(`HTTP ${answer.status}`), { status: answer.status })
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
  await pipeline(Readable.fromWeb(answer.body as import('node:stream/web').ReadableStream), createWriteStream(`${file}.part`, { mode: 0o600 }))
  const got = sizeOf(`${file}.part`)!
  if (bytes !== undefined && got !== bytes) throw new Error(`${got} of ${bytes} bytes arrived`)
  renameSync(`${file}.part`, file)
  return got
}

interface Wanted { name: string; bytes?: number; get: () => Promise<Response> }
interface Count { count: number; bytes: number; skipped: string[] }
/** Fetches some at once. A file gets its name once it is whole, so one that is there is not fetched again. Two names a disk takes for one are both named, and the first is kept. */
async function fetchAll(folder: string, files: Wanted[], sum: Count, seen: Set<string>): Promise<void> {
  const queue = [...files]
  async function one({ name, bytes, get }: Wanted): Promise<void> {
    const to = placeOf(folder, name), alike = name.normalize('NFC').toLowerCase()
    if (!to || seen.has(alike)) { sum.skipped.push(name); return }
    seen.add(alike)
    const there = sizeOf(to)
    let got = bytes === undefined || there === bytes ? there : undefined
    for (let tries = 1; got === undefined; tries++) {
      try { got = await keep(await get(), to, bytes) } catch (error) { if (tries >= TRIES || [401, 403, 404].includes(statusOf(error) ?? 0)) { sum.skipped.push(name); return } }
    }
    sum.count++; sum.bytes += got
  }
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let next = queue.shift(); next; next = queue.shift()) await one(next)
  }))
}
const partOf = ({ count, bytes, skipped }: Count): Part => (skipped.length
  ? { status: 'failed', count, bytes, skipped, reason: `${skipped.length} of ${count + skipped.length} files could not be saved` }
  : { status: count ? 'done' : 'none', count, bytes })

// ─── The parts ─────────────────────────────────────────────────────────────

const SECRET = /(secret|password|private_?key|token|api_?key)$/i
/** Blink never sends a stored secret here. This holds also for a setting that is new. */
export function withoutSecrets(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutSecrets)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).map(([name, inside]) => [name, SECRET.test(name) && typeof inside === 'string' && inside ? '(left out)' : withoutSecrets(inside)]))
}

const pick = (...names: string[]) => (body: Record<string, unknown>) => Object.fromEntries(names.filter((name) => name in body).map((name) => [name, body[name]]))
/** `rare`: a project can be without it. Only what belongs to this project is picked, not what the console offers beside it. */
const SETTINGS: Record<string, { path: (id: string) => string; take?: (body: any) => unknown; rare?: true }> = {
  project: { path: (id) => at`/api/v1/projects/${id}` },
  'sign-in': { path: (id) => at`/api/projects/${id}/auth`, take: (body) => body.auth },
  security: { path: (id) => at`/api/project/${id}/security`, take: (body) => body.policy },
  cors: { path: (id) => at`/api/project/${id}/cors`, take: pick('custom_origins') },
  domains: { path: (id) => at`/api/project/${id}/domains`, take: pick('domains', 'default_domain'), rare: true },
  'data-space': { path: (id) => at`/api/projects/${id}/data-space`, take: pick('dataSpace', 'linked') },
  environment: { path: (id) => at`/api/projects/${id}/secrets`, take: (body) => (body.secrets ?? []).map(pick('key', 'created_at', 'updated_at')) },
  'email-domains': { path: (id) => at`/api/project/${id}/email-domains`, take: pick('domains'), rare: true },
  'email-look': { path: (id) => at`/api/project/${id}/email-branding`, take: (body) => body.saved, rare: true },
  schedules: { path: (id) => at`/api/project/${id}/queue/schedules`, rare: true },
  queues: { path: (id) => at`/api/project/${id}/queue/queues`, rare: true },
}

async function settings({ blink, projectId, out }: Work): Promise<Part> {
  const read = async ([name, { path: from, take = (body: unknown) => body, rare }]: [string, (typeof SETTINGS)[string]]) => {
    const body = await blink.json(from(projectId)).catch((error: unknown) => {
      if (rare && [404, 409].includes(statusOf(error) ?? 0)) return null
      throw Object.assign(new Error(`${name}: ${error instanceof Error ? error.message : String(error)}`), { status: statusOf(error), code: codeOf(error) })
    })
    const value = body && take(body)
    if (value) writeJson(path.join(out, 'settings', `${name}.json`), withoutSecrets(value))
    return !!value
  }
  const saved = await Promise.all(Object.entries(SETTINGS).map(read))
  return { status: 'done', count: saved.filter(Boolean).length }
}

/** Blink's servers from before they gave this list to a key answer a bare 401, though the key has just read the settings. */
function notForKeysYet(error: unknown): never {
  if (statusOf(error) === 401 && !codeOf(error)) throw new Error("Blink's server doesn't give this list to a key yet. Leave out people, or run this again after Blink's next update")
  throw error
}

/** One person a line, so a list of any length is read and written page by page. */
async function people({ blink, projectId, out, state, save }: Work): Promise<Part> {
  const file = path.join(out, 'people.jsonl')
  if (!state.people) { state.people = { cursor: '', count: 0 }; write(file, '') }
  for (let more = true; more;) {
    const before: { cursor: string; count: number } = state.people
    const page: { people?: unknown[]; next_cursor?: string | null } = await blink.json(at`/api/projects/${projectId}/users?${new URLSearchParams({ who: 'app', sort: 'joined', limit: '100', fields: 'email,name,photo_url,status', ...(before.cursor && { cursor: before.cursor }) })}`).catch(notForKeysYet)
    if (!Array.isArray(page.people)) throw new Error('Blink did not send the list of people')
    if (page.next_cursor && page.next_cursor === before.cursor) throw new Error('Blink sent the same page of people twice')
    appendFileSync(file, page.people.map((one) => `${JSON.stringify(withoutSecrets(one))}\n`).join(''))
    state.people = { cursor: page.next_cursor ?? before.cursor, count: before.count + page.people.length }
    save()
    more = !!page.next_cursor
  }
  return { status: state.people.count ? 'done' : 'none', count: state.people.count }
}

async function database({ blink, projectId, out, state, save }: Work): Promise<Part> {
  const exports = at`/api/projects/${projectId}/database/exports`
  // One that was begun before is gone on with, as long as Blink still has that copy.
  const begun = state.database_export && await blink.json(exports + at`/${state.database_export}`).catch(() => null)
  const made: { id: string; bytes: number; as_of: string; tables: unknown[]; more_tables?: number; download: Link } = begun || await blink.json(exports, {})
  state.database_export = made.id
  save()
  let first: Link | null = made.download
  const link = async () => { const next = first ?? (await blink.json(exports + at`/${made.id}`)).download; first = null; return next }
  const part = path.join(out, `database.db.${made.id}.part`)
  await blink.database(link, part, made.bytes)
  chmodSync(part, 0o600)
  renameSync(part, path.join(out, 'database.db'))
  return { status: 'done', count: made.tables.length + (made.more_tables ?? 0), bytes: made.bytes, as_of: made.as_of }
}

const PRIVATE = '_private/'
interface Entry { name: string; metadata?: { size?: number } }
/** Public files and private ones are two lists. */
async function files({ blink, out }: Work): Promise<Part> {
  const sum: Count = { count: 0, bytes: 0, skipped: [] }, seen = new Set<string>()
  for (const folder of ['', PRIVATE]) {
    for (let page: string | undefined = ''; page !== undefined;) {
      const reply: { data?: Entry[]; next_page_token?: string } = await blink.storage(at`list?path=${folder}&recursive=true&limit=1000&page_token=${page}`)
      const found = (reply.data ?? []).map((e) => ({ name: folder + e.name, bytes: e.metadata?.size })).filter(({ name }) => !name.endsWith('/') && (folder || !name.startsWith(PRIVATE)))
      const get = (name: string) => async () => { const url: string = (await blink.storage(at`download?path=${name}`)).data.downloadUrl; return fetch(url, { headers: await blink.headersFor(url) }) }
      await fetchAll(path.join(out, 'files'), found.map((file) => ({ ...file, get: get(file.name) })), sum, seen)
      if (reply.next_page_token && reply.next_page_token === page) throw new Error('Blink sent the same page of files twice')
      page = reply.next_page_token || undefined
    }
  }
  return partOf(sum)
}

async function site({ blink, projectId, out }: Work): Promise<Part> {
  const sum: Count = { count: 0, bytes: 0, skipped: [] }, seen = new Set<string>()
  for (let offset: number | undefined = 0; offset !== undefined;) {
    const page: { files: { path: string; bytes: number; url: string }[]; next_offset?: number } = await blink.json(at`/api/projects/${projectId}/live-files?offset=${offset}`)
    await fetchAll(path.join(out, 'site'), page.files.map(({ path: name, bytes, url }) => ({ name, bytes, get: () => fetch(url) })), sum, seen)
    if (page.next_offset !== undefined && page.next_offset <= offset) throw new Error('Blink sent the same page of the site twice')
    offset = page.next_offset
  }
  return partOf(sum)
}

async function backend({ blink, projectId, out }: Work): Promise<Part> {
  return { status: 'done', bytes: await keep(await blink.answer(at`/api/v1/projects/${projectId}/backend/deploys/download`), path.join(out, 'backend.zip')) }
}

/** What a project made in the Blink app builder was built from: the version that is live, or else the last one that was saved. */
async function source({ blink, projectId, out, state, save }: Work): Promise<Part> {
  const code = at`/api/v1/projects/${projectId}/source`
  const live: string | undefined = !state.source_ref && (await blink.json(at`/api/project/${projectId}/deployments?limit=1`).catch(() => null))?.current_production?.id
  const version: string | undefined = state.source_ref || (live && (await blink.json(at`/api/project/${projectId}/deployments/${live}`).catch(() => null))?.origin?.version_id)
  const tree: { paths: string[]; version_id?: string; commit_sha?: string | null } = await blink.json(code + (version ? at`/tree?ref=${version}` : '/tree'))
  // Every file from one version, also when another one is saved meanwhile.
  const ref = tree.version_id || tree.commit_sha || undefined
  state.source_ref = ref
  save()
  const get = (name: string) => async () => new Response((await blink.json(code + (ref ? at`/file?path=${name}&ref=${ref}` : at`/file?path=${name}`))).text)
  const sum: Count = { count: 0, bytes: 0, skipped: [] }
  await fetchAll(path.join(out, 'source'), tree.paths.map((name) => ({ name, get: get(name) })), sum, new Set())
  // Pictures and files with secrets are refused on purpose, so they don't make it a failure.
  return { ...partOf({ ...sum, skipped: [] }), ...(sum.skipped.length && { skipped: sum.skipped }) }
}

const WORK: Record<PartName, (work: Work) => Promise<Part>> = { settings, people, database, files, site, backend, source }

// ─── The whole ─────────────────────────────────────────────────────────────

/** A new folder, or one this command began and did not finish. */
function begin(projectId: string, out: string): Export {
  const file = path.join(out, 'export.json')
  if (!existsSync(file)) {
    if (existsSync(out) && readdirSync(out).length) throw new ExportFolderError(`${out} is not empty, and no export was begun in it.`, 'Choose another folder.')
    return { project_id: projectId, started_at: new Date().toISOString(), parts: {} }
  }
  const state = JSON.parse(readFileSync(file, 'utf-8')) as Export
  if (state.project_id !== projectId) throw new ExportFolderError(`${out} holds an export of ${state.project_id}.`, 'Choose another folder.')
  if (state.finished_at) throw new ExportFolderError(`${out} holds a finished export from ${state.finished_at}.`, 'Choose another folder for a new one.')
  return state
}

/** `incomplete`: some part failed, and the same call tries it again. */
export async function exportProject(blink: Blink, { projectId, out, without = [], tell = () => {} }: ExportOptions): Promise<Export & { status: 'done' | 'incomplete' }> {
  const state = begin(projectId, out), save = () => writeJson(path.join(out, 'export.json'), state)
  const work: Work = { blink, projectId, out, state, save }
  save()
  for (const name of PARTS) {
    if (without.includes(name)) { state.parts[name] = { status: 'left_out' }; continue }
    if (['done', 'none'].includes(state.parts[name]?.status ?? '')) continue
    tell(name)
    try { state.parts[name] = await WORK[name](work) } catch (error) {
      state.parts[name] = NOTHING.includes(codeOf(error)) ? { status: 'none' } : { status: 'failed', reason: error instanceof Error ? error.message : String(error), ...personIn(error) }
    }
    save()
  }
  const failed = PARTS.some((name) => state.parts[name]?.status === 'failed')
  if (!failed) state.finished_at = new Date().toISOString()
  save()
  return { ...state, status: failed ? 'incomplete' : 'done' }
}
