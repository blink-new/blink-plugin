import { randomUUID } from 'node:crypto'
import { readFile, stat, writeFile } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import { z } from 'zod'
import { ApiError, appAnswer, appRequest, ToolRefusal } from '../lib/api.js'
import { confirmed, confirmInput } from '../lib/confirm.js'
import { csvParts, decodeText, type CsvPart } from '../lib/csv-parts.js'
import { checkDatabaseFile, downloadInto, finish, sizeOf, uploadParts, type Link } from '../lib/database-files.js'

// Whole databases and tables as files, and going back to an earlier moment. → blink.new /api/projects/[id]/database

type Env = 'production' | 'staging'
const projectId = z.string()
const env = z.enum(['production', 'staging']).optional().describe('Default: production, the live database')
const at = z.string().optional().describe('An earlier moment, up to 90 days back: 2h, 3d, or an ISO time such as 2026-12-01T09:00:00Z')
const pathOf = (id: string, what: string) => `/api/projects/${encodeURIComponent(id)}/database/${what}`
/** A client gives up on a call after a minute or so. */
const SECONDS = 45, UPLOAD_LIMIT = 200 * 1024 * 1024

function momentFrom(text: string): string {
  const ago = /^(\d+)([mhd])$/.exec(text.trim())
  const time = ago ? Date.now() - Number(ago[1]) * { m: 60_000, h: 3_600_000, d: 86_400_000 }[ago[2] as 'm' | 'h' | 'd'] : Date.parse(text)
  if (Number.isNaN(time)) throw new ToolRefusal('NOT_A_TIME', `"${text}" is not a time. Nothing was changed.`, 'Use 30m, 2h or 3d for that long ago, or an ISO time.')
  return new Date(time).toISOString()
}

// ─── Export ──────────────────────────────────────────────────────────────────

interface ExportInput { projectId: string; saveTo: string; table?: string; format?: 'sqlite' | 'csv' | 'json' | 'sql'; at?: string; env?: Env; replace?: boolean; exportId?: string }
interface ExportReply { id: string; as_of: string; bytes: number; tables: { name: string; rows: number | null }[]; download: Link; kept_until: string }

async function exportText({ projectId, saveTo, table, format = 'csv', env, replace }: ExportInput) {
  if (format === 'csv' && !table) throw new ToolRefusal('TABLE_NEEDED', 'A CSV file holds one table. Nothing was exported.', 'Give table, or take format sqlite, json or sql for all of them.')
  if (format === 'sql' && table) throw new ToolRefusal('WHOLE_DATABASE_ONLY', 'SQL holds the whole database. Nothing was exported.', 'Leave out table, or take format csv or json.')
  const query = new URLSearchParams({ format, ...(table && { table }), ...(env === 'staging' && { dbEnv: env }) })
  const res = await appAnswer(`${pathOf(projectId, 'export')}?${query}`)
  await writeFile(saveTo, new Uint8Array(await res.arrayBuffer()), { mode: 0o600, flag: replace ? 'w' : 'wx' })
  const cut = res.headers.get('X-Export-Truncated') === 'true'
  return { status: cut ? 'cut_off' : 'done', saved_to: saveTo, format, rows: Number(res.headers.get('X-Export-Rows') ?? 0), ...(cut && { note: 'Not all rows are in it: such a file holds at most 50,000 rows and 25 MB. Format sqlite has no limit.' }) }
}

async function exportDatabase(input: ExportInput) {
  const { projectId, saveTo, env, exportId } = input
  if (!input.replace && await stat(saveTo).catch(() => null)) throw new ToolRefusal('FILE_EXISTS', `${saveTo} is there already. Nothing was exported.`, 'Choose another saveTo, or pass replace: true if the user agrees.')
  if (input.table || (input.format && input.format !== 'sqlite')) return exportText(input)
  const made = await (exportId ? appRequest(pathOf(projectId, `exports/${encodeURIComponent(exportId)}`))
    : appRequest(`${pathOf(projectId, 'exports')}${env === 'staging' ? '?env=staging' : ''}`, { method: 'POST', body: input.at ? { at: momentFrom(input.at) } : {} })) as ExportReply
  const part = `${saveTo}.${made.id}.part`
  if (!await downloadInto(made.download, part, made.bytes, SECONDS)) {
    return { status: 'downloading', exportId: made.id, bytes: await sizeOf(part), of: made.bytes, next: `Call blink_db_export again with the same saveTo and exportId "${made.id}". It goes on where it stopped, until ${made.kept_until}.` }
  }
  await finish(part, saveTo)
  return { status: 'done', saved_to: saveTo, format: 'sqlite', bytes: made.bytes, as_of: made.as_of, tables: made.tables.map((t) => t.name), note: 'It holds the users’ data and password hashes: keep it as safe as the database.' }
}

// ─── Restore ─────────────────────────────────────────────────────────────────

interface RestoreInput { projectId: string; at?: string; file?: string; undo?: boolean; restoreId?: string; cancel?: boolean; confirm?: boolean }
interface RestoreReply { id: string; as_of: string | null; undo: boolean; tables: { name: string; rows?: number | null; now?: number | null }[]; more_tables: number; counting: boolean; shared_with: string[]; deleted_people: number; deletions_known_from: string | null; upload?: Link & { chunk_size: number } }

async function prepareRestore({ projectId, at, file, undo }: RestoreInput): Promise<RestoreReply> {
  if ([at, file, undo].filter(Boolean).length !== 1) throw new ToolRefusal('SAY_WHAT', 'Nothing was changed.', 'Give one of at, file or undo: true. To go on with one that was prepared, give restoreId.')
  const start = (body: object) => appRequest(pathOf(projectId, 'restores'), { method: 'POST', body }) as Promise<RestoreReply>
  if (!file) return start(undo ? { undo: true } : { at: momentFrom(at!) })
  const size = await checkDatabaseFile(file)
  if (size > UPLOAD_LIMIT) throw new ToolRefusal('FILE_TOO_LARGE_HERE', `${file} is too large to send within one call. Nothing was changed.`, `The CLI sends any size: npx @blinkdotnew/cli@latest db restore ${projectId} --file ${file}`)
  const { id, upload } = await start({ bytes: size })
  if (!upload) throw new Error('Blink did not say where to send the file. Call the tool again.')
  await uploadParts(upload, file, size, upload.chunk_size)
  return appRequest(pathOf(projectId, `restores/${id}`), { method: 'POST', body: { action: 'uploaded' } }) as Promise<RestoreReply>
}

/** Counting on both sides takes a large database a few minutes; the next call goes on. */
async function counted(projectId: string, first: RestoreReply): Promise<RestoreReply> {
  const until = Date.now() + SECONDS * 1000
  let view = first
  while (view.counting && Date.now() < until) view = await appRequest(`${pathOf(projectId, `restores/${view.id}`)}?count=${Math.max(4, Math.floor((until - Date.now()) / 1000))}`) as RestoreReply
  return view
}

/** Everything the user has to know before a yes. */
const consequences = (view: RestoreReply): string[] => [
  `The live database becomes what "rows_after" shows${view.shared_with.length ? `, for ${view.shared_with.join(', ')} too` : ''}.`,
  ...(view.deleted_people ? [`People deleted from the app since then: ${view.deleted_people}. They are deleted again.`] : []),
  ...(view.deletions_known_from ? [`People deleted before ${view.deletions_known_from} can come back.`] : []),
  'People deleted only with SQL come back. Passwords and roles are as they were then. Schedules stay as they are now.',
  'What the live database holds now is kept for 90 days; undo: true brings it back.',
]

async function restore(input: RestoreInput) {
  const { projectId, restoreId } = input, path = pathOf(projectId, `restores/${encodeURIComponent(restoreId ?? '')}`)
  if (restoreId && input.cancel) { await appRequest(path, { method: 'DELETE' }); return { status: 'cancelled', note: 'Nothing was changed.' } }
  if (restoreId && input.confirm === true) {
    const done = await appRequest(path, { method: 'POST', body: { action: 'apply' } }) as { undo_until: string; people_left: { id: string; email: string | null }[] }
    return { status: 'restored', undo_until: done.undo_until, ...(done.people_left.length && { people_left: done.people_left, note: 'The app’s own tables still need these people, so they were not deleted again.' }) }
  }
  const view = await counted(projectId, restoreId ? await appRequest(path) as RestoreReply : await prepareRestore(input))
  const again = `Call blink_db_restore with projectId and restoreId "${view.id}"`
  if (view.counting) return { status: 'counting', restoreId: view.id, next: `${again}. Its tables are still being read. Nothing is changed yet.` }
  return {
    status: 'ready', restoreId: view.id, as_of: view.as_of, tables: view.tables.map((t) => ({ name: t.name, rows_now: t.now ?? null, rows_after: t.rows ?? null })), ...(view.more_tables && { more_tables: view.more_tables }),
    consequences: consequences(view), next: `Nothing is changed yet. Show the user the tables and the consequences and ask. If they agree: ${again} and confirm: true. If not: the same with cancel: true.`,
  }
}

async function kept({ projectId, deleteId, confirm }: { projectId: string; deleteId?: string; confirm?: boolean }) {
  const all = await appRequest(pathOf(projectId, 'restores')) as { last: unknown; kept: { id: string; live_until: string; bytes: number }[] }
  if (!deleteId) return all
  const one = all.kept.find((k) => k.id === deleteId)
  if (!one) throw new ToolRefusal('NOT_KEPT', `${deleteId} is not a kept database of this project. Nothing was deleted.`, 'Call the tool without deleteId to see them.')
  const last = all.kept.every((k) => k.live_until <= one.live_until) ? ' It is what the last restore replaced, so undo stops working.' : ''
  confirmed(`This deletes the database that was live until ${one.live_until}. It can't be brought back.${last} The live database stays.`, { confirm })
  await appRequest(pathOf(projectId, `restores/${encodeURIComponent(deleteId)}`), { method: 'DELETE' })
  return { deleted: deleteId }
}

// ─── CSV ─────────────────────────────────────────────────────────────────────

interface CsvInput { projectId: string; table: string; file?: string; content?: string; match?: Record<string, string | null>; env?: Env; check?: boolean; fromLine?: number }
interface CsvCheck { ok: boolean; table: string; rows: number; columns: unknown[]; missing: string[]; problems: unknown[]; problem_count: number; data_space_id: string }
const NOT_BEGUN = ['IMPORT_IN_PROGRESS', 'DATABASE_UNAVAILABLE', 'DATABASE_PAUSED', 'DATABASE_NOT_READY']
const TRIES = 5

async function csvText({ file, content }: CsvInput): Promise<string> {
  if ((file === undefined) === (content === undefined)) throw new ToolRefusal('FILE_NEEDED', 'Nothing was added.', 'Give either file, a path on this computer, or content, the CSV text.')
  if (content !== undefined) return content
  const bytes = await readFile(file!).catch(() => null)
  if (!bytes) throw new ToolRefusal('FILE_NOT_FOUND', `There is no file ${file} on this computer. Nothing was added.`, 'Give the full path of a file.')
  return decodeText(bytes)
}

/** Sends a part until Blink has answered for it. After silence Blink looks what is in before it adds, so no row comes twice. */
async function addPart(send: (part: CsvPart, more: object) => Promise<unknown>, part: CsvPart, importId: string, pause = 1_500): Promise<number> {
  for (let tries = 1, resent = false; ; tries++) {
    try { return ((await send(part, { mode: 'add', import_id: importId, ...(resent && { resent }) })) as { added: number }).added } catch (error) {
      const refused = error instanceof ApiError ? error : null
      if ((refused && refused.status < 502 && refused.body?.retryable !== true) || tries >= TRIES) throw error
      resent ||= !(refused && NOT_BEGUN.includes(refused.code ?? '')) || Number(refused.body?.added ?? 0) > 0
      await sleep(pause * tries)
    }
  }
}

async function importCsv(input: CsvInput) {
  const parts = csvParts(await csvText(input), input.fromLine), importId = randomUUID(), until = Date.now() + SECONDS * 1000
  if (!parts.length) throw new ToolRefusal('NO_ROWS', 'The file has no rows. Nothing was added.', 'The first line holds the names of the columns, and each line after it is a row.')
  let space: string | undefined, added = 0
  const send = (part: CsvPart, more: object) => {
    const query = new URLSearchParams({ ...(input.env === 'staging' && { dbEnv: 'staging' }), ...(space && { data_space: space }) }).toString()
    return appRequest(`${pathOf(input.projectId, 'import/csv')}${query && `?${query}`}`, { method: 'POST', body: { table: input.table, csv: part.csv, first_line: part.firstLine, ...(input.match && { match: input.match }), ...more } })
  }
  const checks: CsvCheck[] = []
  for (const part of parts) checks.push(await send(part, { mode: 'check' }) as CsvCheck)
  const { table, columns, missing } = checks[0], problems = checks.flatMap((c) => c.problems), rows = checks.reduce((sum, c) => sum + c.rows, 0)
  const about = { table, rows, columns, ...(missing.length && { missing }), ...(problems.length && { problems: problems.slice(0, 50), problem_count: checks.reduce((sum, c) => sum + c.problem_count, 0) }) }
  if (!checks.every((c) => c.ok)) return { status: 'does_not_fit', added: 0, ...about, next: 'Nothing was added. Correct the values, or say with match which column of the file goes into which of the table, null to leave one out.' }
  if (input.check) return { status: 'fits', added: 0, ...about }
  space = checks[0].data_space_id
  for (const part of parts) {
    if (Date.now() > until) return { status: 'adding', added, of: rows, next: `Call blink_db_import_csv again with the same input and fromLine: ${part.firstLine}. The rows before that line are in.` }
    try { added += await addPart(send, part, importId) } catch (error) {
      if (error instanceof Error) error.message += ` ${added + Number((error instanceof ApiError && error.body?.added) || 0)} rows were added before that.`
      throw error
    }
  }
  return { status: 'done', added, ...about }
}

export const databaseCopyTools = {
  blink_db_export: {
    description: 'Save the whole database as a SQLite file of any size, now or as it was, or one table as CSV or JSON, on this computer. A large file takes several calls: go on with exportId as the answer says.',
    inputSchema: z.object({
      projectId, saveTo: z.string().describe('Full path of the file to write'), table: z.string().optional().describe('Only this table, as csv (default) or json'),
      format: z.enum(['sqlite', 'csv', 'json', 'sql']).optional().describe('Default: sqlite, or csv with table. csv, json and sql hold at most 50,000 rows and 25 MB'),
      at, env, replace: z.boolean().optional().describe('true: replace the file that is there'), exportId: z.string().optional().describe('From an answer with status "downloading"'),
    }),
    execute: exportDatabase,
  },
  blink_db_restore: {
    description: 'Put the live database back: an earlier moment (at), a SQLite file (file), or what the last restore replaced (undo). The first call changes nothing: it shows each table’s rows now and after, and gives a restoreId. Ask the user, then call again with restoreId and confirm: true, or cancel: true.',
    inputSchema: z.object({
      projectId, at, file: z.string().optional().describe('Full path of a SQLite file, such as one from blink_db_export'), undo: z.boolean().optional(),
      restoreId: z.string().optional().describe('From the first call'), cancel: z.boolean().optional().describe('true, with restoreId: throw the prepared one away'), ...confirmInput,
    }),
    execute: restore,
  },
  blink_db_kept: {
    description: 'The databases that restores replaced, each kept for 90 days. With deleteId, delete one for good to make room.',
    inputSchema: z.object({ projectId, deleteId: z.string().optional(), ...confirmInput }),
    execute: kept,
  },
  blink_db_import_csv: {
    description: 'Add the rows of a CSV file or text to a table. Columns go by their names, every value is checked first, and nothing is added unless all fit. A row whose key is there stops the import; nothing is replaced. check: true only looks.',
    inputSchema: z.object({
      projectId, table: z.string(), file: z.string().optional().describe('Full path of the CSV file on this computer'), content: z.string().optional().describe('The CSV text, instead of file'),
      match: z.record(z.string(), z.string().nullable()).optional().describe('Column of the file to column of the table, or null to leave it out. The others go by name'),
      env, check: z.boolean().optional(), fromLine: z.number().int().min(2).optional().describe('Leave out the rows before this line: go on where an import stopped'),
    }),
    execute: importCsv,
  },
}
