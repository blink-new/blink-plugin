/** The storage tools against a fake Blink: what is sent, who can read an upload, and what waits for a yes. */
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { z } from 'zod'
import { storageTools } from './storage'

const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'blink-mcp-storage-')))
const realDir = process.env.BLINK_PROJECT_DIR
const realFetch = globalThis.fetch, realKey = process.env.BLINK_API_KEY
let n = 0, APP = ''
let sent: { method: string; at: string; auth: string | null; body: any }[] = []
let stored: string[] = []
let failing = new Set<string>()

async function answer(url: URL, body: any): Promise<unknown> {
  const what = url.pathname.split('/').pop()
  if (what === 'data-space') return { dataSpaceId: APP, linked: false }
  if (what === 'reveal') return { type: 'secret', key: 'blnk_wt_day', expires_at: new Date(Date.now() + 86_400_000).toISOString() }
  if (what === 'upload') return { data: { path: 'x.png', visibility: body.public === 'true' ? 'public' : 'private', publicUrl: 'https://files/x.png' } }
  if (what === 'download') return { data: { downloadUrl: 'https://files.example/x.png', size: 3, contentType: 'image/png' } }
  if (what === 'list') {
    const at = url.searchParams.get('path') ?? '', from = Number(url.searchParams.get('page_token') || 0), below = stored.filter((p) => p.startsWith(at))
    return { data: below.slice(from, from + 150).map((p) => ({ name: p.slice(at.length), metadata: { size: 1024 } })), ...(from + 150 < below.length && { next_page_token: String(from + 150) }) }
  }
  if (what === 'remove') return { data: body.paths.filter((p: string) => stored.includes(p)).map((name: string) => ({ name })) }
  const files = body.moves.map((m: any) => ({ fromPath: m.path, toPath: `${m.folder}${m.name ?? m.path.split('/').pop()}` }))
  return { data: { files: files.filter((f: any) => !failing.has(f.fromPath)), failed: files.filter((f: any) => failing.has(f.fromPath)).map((f: any) => ({ ...f, code: 'STORAGE_FILE_EXISTS', message: 'taken' })) } }
}

beforeEach(() => {
  APP = `shop-a1b2c3${String(++n).padStart(2, '0')}`; sent = []; stored = []; failing = new Set()
  process.env.BLINK_API_KEY = 'blnk_ak_test'
  process.env.BLINK_PROJECT_DIR = dir
  globalThis.fetch = (async (address: string, init: RequestInit = {}) => {
    const url = new URL(address), auth = new Headers(init.headers).get('authorization')
    if (url.host === 'files.example') { sent.push({ method: 'GET', at: 'the storage provider', auth, body: undefined }); return new Response('png') }
    const body = init.body instanceof FormData ? Object.fromEntries(init.body) : init.body && JSON.parse(String(init.body))
    sent.push({ method: init.method ?? 'GET', at: url.pathname.split('/').pop()!, auth, body })
    return Response.json(await answer(url, body))
  }) as typeof fetch
})
afterEach(() => { globalThis.fetch = realFetch; if (realKey === undefined) delete process.env.BLINK_API_KEY; else process.env.BLINK_API_KEY = realKey })
afterAll(() => { rmSync(dir, { recursive: true, force: true }); if (realDir === undefined) delete process.env.BLINK_PROJECT_DIR; else process.env.BLINK_PROJECT_DIR = realDir })

const call = (name: keyof typeof storageTools, input: Record<string, unknown>): Promise<any> => {
  const tool = storageTools[name] as { inputSchema: z.ZodType; execute: (input: any) => Promise<unknown> }
  return tool.execute(tool.inputSchema.parse({ projectId: APP, ...input }))
}
const of = (at: string) => sent.filter((s) => s.at === at)

it('a list of everything says when private files are left out', async () => {
  stored = ['_private/a.txt']
  expect(await call('blink_storage_list', { recursive: true })).toMatchObject({ notice: expect.stringContaining('prefix: "_private/"') })
  stored = ['a.txt']
  expect(await call('blink_storage_list', { recursive: true })).not.toHaveProperty('notice')
  sent = []
  await call('blink_storage_list', {})
  expect(of('list')).toHaveLength(1)
})

describe('upload', () => {
  it('has to say who can read the file', () => {
    expect(() => call('blink_storage_upload', { content: 'x', name: 'a.txt' })).toThrow('public')
  })

  it('sends a file of this computer, or text, with its type, as the project', async () => {
    writeFileSync(path.join(dir, 'logo.png'), 'png')
    expect(await call('blink_storage_upload', { file: path.join(dir, 'logo.png'), public: true, folder: '/images/' })).toMatchObject({ path: 'x.png', visibility: 'public', bytes: 3 })
    await call('blink_storage_upload', { content: '# FAQ', name: 'faq.md', public: false })
    const [picture, text] = of('upload')
    expect(picture).toMatchObject({ auth: 'Bearer blnk_wt_day', body: { public: 'true', path: 'images' } })
    expect([picture.body.file.name, picture.body.file.type]).toEqual(['logo.png', 'image/png'])
    expect([text.body.public, text.body.path, text.body.file.type.split(';')[0], await text.body.file.text()]).toEqual(['false', undefined, 'text/markdown', '# FAQ'])
  })

  it('never takes a new project\'s permanent key for it', async () => {
    await call('blink_storage_upload', { content: 'x', name: 'a.txt', public: false })
    expect(of('reveal')[0].body).toEqual({ type: 'secret', temporary: true })
  })

  writeFileSync(path.join(dir, '.env'), 'SECRET=1')
  it.each([[{}, 'FILE_NEEDED'], [{ file: '/nope/a.png' }, 'FILE_NOT_FOUND'], [{ file: tmpdir() }, 'FILE_NOT_FOUND'], [{ file: '/etc/hosts' }, 'OUTSIDE_PROJECT'], [{ file: '.env' }, 'HIDDEN_FILE']])('sends nothing for %j', async (input, code) => {
    await expect(call('blink_storage_upload', { ...input, public: false })).rejects.toMatchObject({ code })
    expect(sent).toEqual([])
  })
})

describe('download', () => {
  it('saves the bytes, gives the storage provider no key, and replaces nothing unasked', async () => {
    const saveTo = path.join(dir, 'down.png')
    expect(await call('blink_storage_download', { path: 'a/x.png', saveTo })).toMatchObject({ saved_to: saveTo, bytes: 3 })
    expect(readFileSync(saveTo, 'utf8')).toBe('png')
    expect(of('the storage provider')[0].auth).toBeNull()
    await expect(call('blink_storage_download', { path: 'a/x.png', saveTo })).rejects.toMatchObject({ code: 'FILE_EXISTS' })
    await call('blink_storage_download', { path: 'a/x.png', saveTo, replace: true })
    sent = []
    for (const elsewhere of ['../x.png', '/tmp/x.png', '.zshrc', '.git/hooks/pre-commit']) await expect(call('blink_storage_download', { path: 'a/x.png', saveTo: elsewhere, replace: true })).rejects.toThrow('nothing was written')
    expect(sent).toEqual([])
    expect(existsSync(saveTo)).toBe(true)
  })
})

describe('move', () => {
  it.each([
    [{ path: 'a/x.png', folder: 'b' }, { moves: [{ path: 'a/x.png', folder: 'b/' }] }],
    [{ path: 'a/x.png', folder: '' }, { moves: [{ path: 'a/x.png', folder: '' }] }],
    [{ path: 'a/x.png', name: 'y.png' }, { moves: [{ path: 'a/x.png', folder: 'a/', name: 'y.png' }] }],
    [{ path: 'a/x.png', public: false }, { moves: [{ path: 'a/x.png', folder: '_private/a/' }], public: false }],
    [{ path: '_private/a/x.png', public: true }, { moves: [{ path: '_private/a/x.png', folder: 'a/' }], public: true }],
    [{ path: '_private/a/x.png', folder: 'b/', public: true }, { moves: [{ path: '_private/a/x.png', folder: 'b/' }], public: true }],
    [{ path: 'a/x.png', folder: 'b/', public: true }, { moves: [{ path: 'a/x.png', folder: 'b/' }] }],
  ])('%j', async (input, body) => {
    expect(await call('blink_storage_move', input)).toMatchObject({ moved: 1 })
    expect(of('move')[0].body).toEqual(body)
  })

  it.each([
    [{ path: 'a/x.png' }, 'NOTHING_TO_DO'], [{ path: 'a/x.png', folder: '_private/' }, 'CHANGES_VISIBILITY'], [{ path: '_private/x.png', folder: 'a/' }, 'CHANGES_VISIBILITY'],
    [{ path: 'a/', folder: 'a/b/', confirm: true }, 'INSIDE_ITSELF'], [{ path: 'a/', name: 'b', confirm: true }, 'FOLDER_NAME'], [{ path: '_private/', public: true, confirm: true }, 'FOLDER_NEEDED'],
  ])('refuses %j', async (input, code) => {
    await expect(call('blink_storage_move', input)).rejects.toMatchObject({ code })
    expect(of('move')).toEqual([])
  })

  it('of a folder waits for a yes, keeps what is in it in place, and sends 100 at a time', async () => {
    stored = [...Array.from({ length: 160 }, (_, i) => `a/b/${i}.png`), 'ab/1.png']
    await expect(call('blink_storage_move', { path: 'a/', folder: 'z/' })).rejects.toMatchObject({ code: 'CONFIRMATION_NEEDED', message: expect.stringContaining('160 files (160 KB)') })
    expect(of('move')).toEqual([])
    expect(await call('blink_storage_move', { path: 'a/', folder: 'z/', confirm: true })).toMatchObject({ moved: 160, more_files: 60 })
    expect(of('move').map((s) => s.body.moves.length)).toEqual([100, 60])
    expect(of('move')[0].body.moves[0]).toEqual({ path: 'a/b/0.png', folder: 'z/b/' })
  })

  it('says which file stayed, and that nothing is to be done for one that is there already', async () => {
    failing = new Set(['a/x.png'])
    expect(await call('blink_storage_move', { path: 'a/x.png', folder: 'b/' })).toMatchObject({ moved: 0, failed: [{ path: 'a/x.png', code: 'STORAGE_FILE_EXISTS' }] })
    expect(await call('blink_storage_move', { path: 'a/x.png', public: true })).toMatchObject({ moved: 0, note: 'a/x.png is public already.' })
  })
})

describe('delete', () => {
  it('takes one file or several at once, after a yes', async () => {
    stored = ['a.png', 'b.png']
    await expect(call('blink_storage_delete', { path: 'a.png' })).rejects.toMatchObject({ code: 'CONFIRMATION_NEEDED', message: expect.stringContaining('a.png') })
    expect(of('remove')).toEqual([])
    expect(await call('blink_storage_delete', { path: 'a.png', confirm: true })).toEqual({ deleted: 1, not_found: 0, failed: [] })
    expect(await call('blink_storage_delete', { paths: ['b.png', 'gone.png'], confirm: true })).toEqual({ deleted: 1, not_found: 1, failed: [] })
  })

  it('of a folder says how much would go and waits for a yes; the whole project never goes', async () => {
    stored = ['a/1.png', 'a/b/2.png', 'ab/3.png']
    await expect(call('blink_storage_delete', { path: 'a/' })).rejects.toMatchObject({ code: 'CONFIRMATION_NEEDED', message: expect.stringContaining('2 files') })
    for (const input of [{ path: '/' }, { path: '', confirm: true }]) await expect(call('blink_storage_delete', { ...input, confirm: true })).rejects.toMatchObject({ code: 'FOLDER_NEEDED' })
    expect(of('remove')).toEqual([])
    expect(await call('blink_storage_delete', { path: 'a/', confirm: true })).toMatchObject({ deleted: 2 })
    expect(of('remove')[0].body.paths).toEqual(['a/1.png', 'a/b/2.png'])
  })
})
