/** blink_project_export against a fake Blink. The engine is the CLI's, whose tests go through every part. */
import { createHash } from 'node:crypto'
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { projectExportTools } from './project-export'

const ID = 'shop-a1b2c3d4', home = realpathSync(mkdtempSync(path.join(tmpdir(), 'blink-mcp-whole-'))), DB = Buffer.from('SQLite format 3\0 rows')
const realFetch = globalThis.fetch, realKey = process.env.BLINK_API_KEY, realDir = process.env.BLINK_PROJECT_DIR
let down = false, calls: string[] = []
const exported = { id: 'pitr-dl-1-2', bytes: DB.length, as_of: 'now', tables: [{}], download: { url: 'https://host.example/db', grant: 'g', expires_at: '' } }
function answer(method: string, { host, pathname, searchParams }: URL): Response {
  const at = pathname.replaceAll(ID, ':id'), none = (code?: string) => Response.json({ error: 'None.', code }, { status: 404 })
  if (host === 'host.example') return new Response(new Uint8Array(Buffer.concat([DB, createHash('sha256').update(DB).digest()])), { headers: { 'Lead-Bytes': '0' } })
  if (host === 'files.example') return new Response('hello')
  if (at.endsWith('/reveal')) return Response.json({ key: 'blnk_wt_x' })
  if (at.endsWith('/list')) return Response.json({ data: searchParams.get('path') ? [] : [{ name: 'public/a.txt', metadata: { size: 5 } }] })
  if (at.endsWith('/download') && at.includes('/storage/')) return Response.json({ data: { downloadUrl: 'https://files.example/a' } })
  if (at.endsWith('/live-files')) return down ? Response.json({ error: 'down' }, { status: 500 }) : Response.json({ files: [{ path: 'index.html', bytes: 5, url: 'https://files.example/i' }] })
  if (at.endsWith('/users')) return down ? Response.json({ error: 'No.', code: 'KEY_NEEDS_PERMISSION', needs_person: { id: 'np_1', url: 'https://blink.new/p/np_1', why: 'w' } }, { status: 403 }) : Response.json({ people: [{ id: 'usr_1' }], next_cursor: null })
  if (at.endsWith('/exports')) return method === 'POST' ? Response.json(exported) : none()
  if (at.endsWith('/secrets')) return Response.json({ secrets: [{ key: 'STRIPE_KEY', value: 'sk_live_1' }] })
  if (at.endsWith('/data-space')) return Response.json({ dataSpaceId: ID, dataSpace: { id: ID } })
  if (at.endsWith('/backend/deploys/download')) return none('DEPLOY_NOT_FOUND')
  if (at.includes('/source/')) return none('NO_SOURCE_YET')
  return at.includes('/queue/') ? none() : Response.json({ id: ID, policy: {}, auth: {}, domains: [] })
}
beforeEach(() => {
  down = false; calls = []; process.env.BLINK_API_KEY = 'blnk_ak_test'; process.env.BLINK_PROJECT_DIR = home
  globalThis.fetch = (async (address: string, init: RequestInit = {}) => { const url = new URL(address); calls.push(url.pathname); return answer(init.method ?? 'GET', url) }) as typeof fetch
})
afterEach(() => { globalThis.fetch = realFetch; if (realKey === undefined) delete process.env.BLINK_API_KEY; else process.env.BLINK_API_KEY = realKey; if (realDir === undefined) delete process.env.BLINK_PROJECT_DIR; else process.env.BLINK_PROJECT_DIR = realDir })
afterAll(() => rmSync(home, { recursive: true, force: true }))
const { execute, inputSchema } = projectExportTools.blink_project_export
const save = (input: object): Promise<any> => execute(inputSchema.parse({ projectId: ID, ...input }))

describe('blink_project_export', () => {
  it('saves the parts, says what the project has none of, and holds no secret', async () => {
    const saveTo = path.join(home, 'a'), done = await save({ saveTo })
    expect(done).toMatchObject({ status: 'done', folder: saveTo, parts: { database: { status: 'done' }, files: { count: 1 }, site: { count: 1 }, people: { count: 1 }, backend: { status: 'none' }, source: { status: 'none' } } })
    expect(readFileSync(path.join(saveTo, 'database.db')).equals(DB)).toBe(true)
    expect(readFileSync(path.join(saveTo, 'settings/environment.json'), 'utf-8')).toMatch(/STRIPE_KEY/)
    expect(readFileSync(path.join(saveTo, 'settings/environment.json'), 'utf-8')).not.toContain('sk_live_1')
  })

  it('two calls at once are one export, and a later one goes on with what is missing', async () => {
    const saveTo = path.join(home, 'b')
    down = true
    const [one, two] = await Promise.all([save({ saveTo }), save({ saveTo })])
    expect([one.status, two.status, one.parts.site.status]).toEqual(['incomplete', 'incomplete', 'failed'])
    expect(calls.filter((at) => at.endsWith('/exports'))).toHaveLength(1)
    expect(one.parts.people.needs_person.url).toBe('https://blink.new/p/np_1')
    down = false; calls = []
    expect(await save({ saveTo })).toMatchObject({ status: 'done' })
    expect(calls.some((at) => at.endsWith('/exports') || at.endsWith('/list'))).toBe(false)
  })

  it('wants a folder of its own, in the project', async () => {
    const taken = path.join(home, 'c')
    mkdirSync(taken); writeFileSync(path.join(taken, 'mine'), 'x')
    await expect(save({ saveTo: taken })).rejects.toMatchObject({ code: 'FOLDER_TAKEN' })
    for (const saveTo of ['/tmp/elsewhere', '..', '.']) await expect(save({ saveTo })).rejects.toMatchObject({ code: 'OUTSIDE_PROJECT' })
    await expect(save({ saveTo: '.git/copy' })).rejects.toMatchObject({ code: 'HIDDEN_FILE' })
    expect([calls, existsSync(path.join(taken, 'export.json'))]).toEqual([[], false])
  })
})
