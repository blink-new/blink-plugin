/** Export, restore, CSV and staging against a fake Blink: what a first call changes (nothing), and what a yes sends. */
import { createHash } from 'node:crypto'
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { z } from 'zod'
import { projectDataTools } from './project-data'

const APP = 'shop-a1b2c3d4', dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'blink-mcp-db-'))), realDir = process.env.BLINK_PROJECT_DIR
const realFetch = globalThis.fetch, realKey = process.env.BLINK_API_KEY
type Reply = { status?: number; body?: unknown; headers?: Record<string, string>; text?: string }
let sent: { call: string; body?: any; headers: Headers }[] = []
let replies: Record<string, Reply | ((body: any) => Reply)> = {}

/** The Worker that hands out a database: lead bytes, the file from where the caller is, its SHA-256. `cut` ends it early. */
const FILE = Buffer.from('SQLite format 3\0 and all the rows of it'), SUM = createHash('sha256').update(FILE).digest()
let cut: number | null = null, wrongSum = false
function database(from: number): Response {
  const body = cut === null ? Buffer.concat([Buffer.from('....'), FILE.subarray(from), wrongSum ? Buffer.alloc(32) : SUM]) : Buffer.concat([Buffer.from('....'), FILE.subarray(from, cut)])
  return new Response(body, { headers: { 'Lead-Bytes': '4' } })
}

beforeEach(() => {
  sent = []; replies = {}; cut = null; wrongSum = false
  process.env.BLINK_API_KEY = 'blnk_ak_test'
  process.env.BLINK_PROJECT_DIR = dir
  globalThis.fetch = (async (address: string, init: RequestInit = {}) => {
    const url = new URL(address), headers = new Headers(init.headers), text = typeof init.body === 'string' ? JSON.parse(init.body) : undefined
    if (url.host === 'files.example') { sent.push({ call: `${init.method} file${url.pathname}`, headers }); return init.method === 'PUT' ? new Response(null, { status: 204 }) : database(Number(headers.get('go-on-from'))) }
    const call = `${init.method ?? 'GET'} ${url.pathname.replace(`/api/projects/${APP}/database/`, '')}`
    sent.push({ call: call + url.search, body: text, headers })
    const found = replies[call + url.search] ?? replies[call] ?? { body: { ok: true } }, reply = typeof found === 'function' ? found(text) : found
    return reply.text !== undefined ? new Response(reply.text, { headers: reply.headers }) : Response.json(reply.body, { status: reply.status ?? 200 })
  }) as typeof fetch
})
afterEach(() => { globalThis.fetch = realFetch; if (realKey === undefined) delete process.env.BLINK_API_KEY; else process.env.BLINK_API_KEY = realKey })
afterAll(() => { rmSync(dir, { recursive: true, force: true }); if (realDir === undefined) delete process.env.BLINK_PROJECT_DIR; else process.env.BLINK_PROJECT_DIR = realDir })

const call = (name: keyof typeof projectDataTools, input: Record<string, unknown> = {}): Promise<any> => {
  const tool = projectDataTools[name] as { inputSchema: z.ZodType; execute: (input: any) => Promise<unknown> }
  return tool.execute(tool.inputSchema.parse({ projectId: APP, ...input }))
}
const calls = () => sent.map((s) => s.call)
const changes = () => calls().filter((c) => !c.startsWith('GET'))
let n = 0
const file = (ending = 'db') => path.join(dir, `f${++n}.${ending}`)

describe('blink_db_export', () => {
  const made = { id: 'pitr-dl-1-2', as_of: '2026-12-30T10:00:00Z', bytes: FILE.length, tables: [{ name: 'users', rows: 2 }], download: { url: 'https://files.example/get', grant: 'g', expires_at: '' }, kept_until: '2026-12-31T10:00:00Z' }
  beforeEach(() => { replies['POST exports'] = { body: made }; replies[`GET exports/${made.id}`] = { body: made } })

  it('saves the whole database, byte for byte, for this user alone', async () => {
    const saveTo = file()
    expect(await call('blink_db_export', { saveTo, at: '2026-12-01T09:00:00Z' })).toMatchObject({ status: 'done', saved_to: saveTo, tables: ['users'] })
    expect(readFileSync(saveTo).equals(FILE)).toBe(true)
    expect(statSync(saveTo).mode & 0o777).toBe(0o600)
    expect(sent[0]).toMatchObject({ call: 'POST exports', body: { at: '2026-12-01T09:00:00.000Z' } })
    expect(sent[1].headers.get('authorization')).toBe('Bearer g')
  })

  it('goes on in the next call where a cut one stopped, without a second copy', async () => {
    const saveTo = file()
    cut = 20
    const first = await call('blink_db_export', { saveTo })
    expect(first).toMatchObject({ status: 'downloading', exportId: made.id, bytes: 20, of: FILE.length })
    expect(existsSync(saveTo)).toBe(false)
    cut = null
    expect(await call('blink_db_export', { saveTo, exportId: first.exportId })).toMatchObject({ status: 'done' })
    expect(readFileSync(saveTo).equals(FILE)).toBe(true)
    expect(sent.at(-1)!.headers.get('go-on-from')).toBe('20')
    expect(calls().filter((c) => c === 'POST exports')).toHaveLength(1)
  })

  it('keeps no file that is not the one Blink sent', async () => {
    const saveTo = file()
    wrongSum = true
    await expect(call('blink_db_export', { saveTo })).rejects.toThrow('not kept')
    expect([existsSync(saveTo), existsSync(`${saveTo}.${made.id}.part`)]).toEqual([false, false])
  })

  it('saves a table as text, says when it is cut off, and replaces nothing unasked', async () => {
    replies['GET export'] = { text: 'id\n1\n', headers: { 'content-type': 'text/csv', 'X-Export-Rows': '1', 'X-Export-Truncated': 'true' } }
    const saveTo = file('csv')
    expect(await call('blink_db_export', { saveTo, table: 'users', env: 'staging' })).toMatchObject({ status: 'cut_off', rows: 1 })
    expect(readFileSync(saveTo, 'utf8')).toBe('id\n1\n')
    expect(calls()).toEqual(['GET export?format=csv&table=users&dbEnv=staging'])
    await expect(call('blink_db_export', { saveTo, table: 'users' })).rejects.toMatchObject({ code: 'FILE_EXISTS' })
    await expect(call('blink_db_export', { saveTo: file(), format: 'csv' })).rejects.toMatchObject({ code: 'TABLE_NEEDED' })
    sent = []
    for (const [saveTo, code] of [['/tmp/out.db', 'OUTSIDE_PROJECT'], ['../out.db', 'OUTSIDE_PROJECT'], ['.git/hooks/pre-commit', 'HIDDEN_FILE']]) await expect(call('blink_db_export', { saveTo, replace: true })).rejects.toMatchObject({ code })
    await expect(call('blink_db_restore', { file: '/etc/hosts' })).rejects.toMatchObject({ code: 'OUTSIDE_PROJECT' })
    expect(sent).toEqual([])
  })
})

describe('blink_db_restore', () => {
  const view = { id: 'r1', as_of: '2026-12-30T08:00:00Z', undo: false, tables: [{ name: 'users', rows: 5, now: 2 }], more_tables: 0, counting: false, shared_with: ['Shop iOS'], deleted_people: 1, deletions_known_from: null }

  it('only prepares and compares at first, and says what a yes means', async () => {
    replies['POST restores'] = { body: view }
    const reply = await call('blink_db_restore', { at: '2h' })
    expect(reply).toMatchObject({ status: 'ready', restoreId: 'r1', tables: [{ name: 'users', rows_now: 2, rows_after: 5 }] })
    expect(reply.consequences.join(' ')).toMatch(/Shop iOS.*deleted from the app since then: 1.*undo: true/)
    expect(changes()).toEqual(['POST restores'])
  })

  it('confirm: true alone never restores: there has to be a comparison first', async () => {
    replies['POST restores'] = { body: view }
    expect((await call('blink_db_restore', { undo: true, confirm: true })).status).toBe('ready')
    expect(sent.some((s) => s.body?.action === 'apply')).toBe(false)
  })

  it('switches with the id and a yes, or throws the prepared one away', async () => {
    replies['POST restores/r1'] = { body: { undo_until: '2027-03-30', people_left: [] } }
    expect(await call('blink_db_restore', { restoreId: 'r1', confirm: true })).toEqual({ status: 'restored', undo_until: '2027-03-30' })
    expect(sent[0].body).toEqual({ action: 'apply' })
    expect(await call('blink_db_restore', { restoreId: 'r1', cancel: true })).toMatchObject({ status: 'cancelled' })
    expect(calls().at(-1)).toBe('DELETE restores/r1')
  })

  it('sends a SQLite file in parts, and refuses anything else before it asks Blink', async () => {
    const good = Buffer.alloc(4096 * 3)
    good.write('SQLite format 3\0'); good.writeUInt16BE(4096, 16); good[18] = 2; good[19] = 2; good.writeUInt32BE(1, 56)
    const from = file()
    writeFileSync(from, good)
    replies['POST restores'] = { body: { ...view, upload: { url: 'https://files.example/put', grant: 'g', expires_at: '', chunk_size: 8192 } } }
    replies['POST restores/r1'] = { body: view }
    expect((await call('blink_db_restore', { file: from })).status).toBe('ready')
    expect(changes().sort()).toEqual(['POST restores', 'POST restores/r1', 'PUT file/put/0', 'PUT file/put/1'])
    sent = []
    const text = file('txt')
    writeFileSync(text, 'hello')
    for (const [input, code] of [[{ file: text }, 'NOT_A_DATABASE'], [{ file: '/nope.db' }, 'FILE_NOT_FOUND'], [{}, 'SAY_WHAT'], [{ at: '2h', undo: true }, 'SAY_WHAT'], [{ at: 'yesterday-ish' }, 'NOT_A_TIME']] as const) await expect(call('blink_db_restore', input)).rejects.toMatchObject({ code })
    expect(sent).toEqual([])
  })

  it('a kept database goes only with a yes', async () => {
    replies['GET restores'] = { body: { last: null, kept: [{ id: 'k1', live_until: '2026-12-29', bytes: 1 }] } }
    await expect(call('blink_db_kept', { deleteId: 'k1' })).rejects.toMatchObject({ code: 'CONFIRMATION_NEEDED', message: expect.stringContaining('undo stops working') })
    await expect(call('blink_db_kept', { deleteId: 'k9', confirm: true })).rejects.toMatchObject({ code: 'NOT_KEPT' })
    expect(changes()).toEqual([])
    expect(await call('blink_db_kept', { deleteId: 'k1', confirm: true })).toEqual({ deleted: 'k1' })
  })
})

describe('blink_db_import_csv', () => {
  const fits = { ok: true, table: 'orders', rows: 2, columns: [{ from: 'id', to: 'id' }], missing: [], problems: [], problem_count: 0, data_space_id: 'space-1' }
  let adds: any[] = []
  const answer = (fate: Reply[]) => (body: any): Reply => { if (body.mode === 'check') return { body: fits }; adds.push(body); return fate.shift() ?? { body: { added: 2 } } }
  beforeEach(() => { adds = [] })

  it('checks first, then adds to the database that was checked', async () => {
    replies['POST import/csv'] = answer([])
    expect(await call('blink_db_import_csv', { table: 'orders', content: 'id\n1\n2', match: { extra: null } })).toMatchObject({ status: 'done', added: 2 })
    expect(calls()).toEqual(['POST import/csv', 'POST import/csv?data_space=space-1'])
    expect(sent[0].body).toMatchObject({ mode: 'check', table: 'orders', first_line: 2, match: { extra: null } })
  })

  it('adds nothing when a value does not fit, or with check: true', async () => {
    replies['POST import/csv'] = { body: { ...fits, ok: false, problems: [{ line: 2 }], problem_count: 1 } }
    expect(await call('blink_db_import_csv', { table: 'orders', content: 'id\nx' })).toMatchObject({ status: 'does_not_fit', added: 0, problem_count: 1 })
    replies['POST import/csv'] = answer([])
    expect(await call('blink_db_import_csv', { table: 'orders', content: 'id\n1', check: true })).toMatchObject({ status: 'fits', added: 0 })
    expect(adds).toEqual([])
  })

  it('sends a part again after silence under the same import, and stops at a refusal', async () => {
    replies['POST import/csv'] = answer([{ status: 504, body: {} }])
    await call('blink_db_import_csv', { table: 'orders', content: 'id\n1\n2' })
    expect(adds.map((a) => a.resent)).toEqual([undefined, true])
    expect(new Set(adds.map((a) => a.import_id)).size).toBe(1)
    replies['POST import/csv'] = answer([{ status: 400, body: { error: 'UNIQUE', code: 'SQL_EXECUTION_ERROR', added: 0 } }])
    await expect(call('blink_db_import_csv', { table: 'orders', content: 'id\n1\n2' })).rejects.toThrow('0 rows were added before that')
  })
})

describe('staging', () => {
  const none = { tablesCreated: [], columnsAdded: [], indexesCreated: [], viewsCreated: [], triggersCreated: [], unsupportedChanges: [] }
  const diff = (sql: string, more = {}) => ({ body: { ...none, tablesCreated: ['notes'], sql: `-- Generated: ${Math.random()}\n${sql}`, statementCount: 1, upToDate: false, compared_with: 'live-1', data_space_id: 'space-1', ...more } })

  it('create copies no rows, and makes the live database of a new project first', async () => {
    let made = false
    replies['POST staging'] = () => (made ? { status: 201, body: { success: true } } : { status: 400, body: { error: 'no', code: 'PRODUCTION_DB_NOT_READY' } })
    replies[`POST /api/v1/projects/${APP}/databases`] = () => { made = true; return { body: {} } }
    await call('blink_db_staging', { action: 'create' })
    expect(calls()).toEqual(['POST staging', `POST /api/v1/projects/${APP}/databases`, 'POST staging'])
  })

  it('apply sends exactly what was shown, for the database it was compared with, after a yes', async () => {
    replies['GET staging/migration-sql'] = () => diff('CREATE TABLE notes (id TEXT);')
    replies['POST import'] = { body: { statementsExecuted: 1 } }
    const { compareId, tables } = await call('blink_db_staging', { action: 'diff' })
    expect(tables).toEqual(['notes'])
    await expect(call('blink_db_staging_apply', { compareId })).rejects.toMatchObject({ code: 'CONFIRMATION_NEEDED' })
    expect(changes()).toEqual([])
    expect(await call('blink_db_staging_apply', { compareId, confirm: true })).toMatchObject({ status: 'live', tables: ['notes'] })
    expect(changes()).toEqual(['POST import?dbEnv=production&data_space=space-1&compared_with=live-1'])
  })

  it('apply refuses when staging or live is another one than the user saw', async () => {
    replies['GET staging/migration-sql'] = () => diff('CREATE TABLE notes (id TEXT);')
    const { compareId } = await call('blink_db_staging', { action: 'diff' })
    for (const now of [() => diff('CREATE TABLE more (id TEXT);'), () => diff('CREATE TABLE notes (id TEXT);', { compared_with: 'live-2' })]) {
      replies['GET staging/migration-sql'] = now
      await expect(call('blink_db_staging_apply', { compareId, confirm: true })).rejects.toMatchObject({ code: 'STAGING_CHANGED' })
    }
    expect(changes()).toEqual([])
  })

  it.each([['blink_db_staging_copy_rows', 'POST staging/rows'], ['blink_db_staging_delete', 'DELETE staging']] as const)('%s waits for a yes', async (tool, change) => {
    replies['GET staging'] = { body: { staging: { status: 'ready' } } }
    await expect(call(tool)).rejects.toMatchObject({ code: 'CONFIRMATION_NEEDED' })
    expect(changes()).toEqual([])
    await call(tool, { confirm: true })
    expect(changes()).toEqual([change])
  })
})
