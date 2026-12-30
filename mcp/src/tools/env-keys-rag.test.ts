/** Environment, project keys and the knowledge base against a fake Blink: a secret never reaches an answer unasked, and nothing is lost without a yes. */
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { z } from 'zod'
import { allTools } from './index'

const APP = 'shop-a1b2c3d4', dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'blink-mcp-env-')))
const realFetch = globalThis.fetch, realKey = process.env.BLINK_API_KEY, realDir = process.env.BLINK_PROJECT_DIR
type Reply = { status?: number; body: unknown }
let sent: { call: string; body?: any }[] = []
let replies: Record<string, Reply | ((body: any) => Reply)> = {}

beforeEach(() => {
  sent = []; replies = {
    [`POST /api/project/${APP}/api-keys/reveal`]: { body: { key: 'blnk_wt_test' } },
    [`GET /api/projects/${APP}/data-space`]: { body: { dataSpaceId: APP } },
  }
  process.env.BLINK_API_KEY = 'blnk_ak_test'; process.env.BLINK_PROJECT_DIR = dir
  globalThis.fetch = (async (address: string, init: RequestInit = {}) => {
    const { pathname, search } = new URL(address), call = `${init.method ?? 'GET'} ${pathname}`, body = init.body ? JSON.parse(String(init.body)) : undefined
    sent.push({ call: call + search, body })
    const found = replies[call + search] ?? replies[call] ?? { body: { ok: true } }, reply = typeof found === 'function' ? found(body) : found
    return Response.json(reply.body, { status: reply.status ?? 200 })
  }) as typeof fetch
})
afterEach(() => { globalThis.fetch = realFetch; if (realKey === undefined) delete process.env.BLINK_API_KEY; else process.env.BLINK_API_KEY = realKey; if (realDir === undefined) delete process.env.BLINK_PROJECT_DIR; else process.env.BLINK_PROJECT_DIR = realDir })
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const call = (name: keyof typeof allTools, input: Record<string, unknown> = {}): Promise<any> => {
  const tool = allTools[name] as { inputSchema: z.ZodType; execute: (input: any) => Promise<unknown> }
  return tool.execute(tool.inputSchema.parse({ projectId: APP, ...input }))
}
const changes = () => sent.filter((s) => !s.call.startsWith('GET') && !s.call.endsWith('/reveal'))
let n = 0
const file = (text?: string | Buffer, ending = 'txt') => { const to = path.join(dir, `f${++n}.${ending}`); if (text !== undefined) writeFileSync(to, text); return to }

describe('environment variables', () => {
  const VAULT = `/api/projects/${APP}/secrets`
  const PEM = '-----BEGIN KEY-----\nabc\ndef\n-----END KEY-----'
  beforeEach(() => {
    replies[`GET ${VAULT}`] = { body: { secrets: [{ id: 'sec_1', key: 'STRIPE_KEY' }, { id: 'sec_2', key: 'PEM' }] } }
    replies[`GET ${VAULT}?reveal=1`] = { body: { secrets: [{ id: 'sec_1', key: 'STRIPE_KEY', value: 'sk_live_1' }, { id: 'sec_2', key: 'PEM', value: PEM }] } }
  })

  it('a value in a file is saved without being in the call or the answer', async () => {
    replies[`POST ${VAULT}`] = { body: { success: true, secret: { key: 'PEM' } } }
    expect(JSON.stringify(await call('blink_env_set', { key: 'PEM', valueFile: file(`${PEM}\n`) }))).not.toContain('BEGIN')
    expect(changes()).toEqual([{ call: `POST ${VAULT}`, body: { key: 'PEM', value: PEM } }])
    for (const wrong of [{}, { value: 'a', valueFile: file('b') }]) await expect(call('blink_env_set', { key: 'A', ...wrong })).rejects.toMatchObject({ code: 'VALUE_NEEDED' })
    await expect(call('blink_env_set', { key: 'A', valueFile: path.join(dir, 'none') })).rejects.toMatchObject({ code: 'FILE_NOT_FOUND' })
    // A text the agent has read could ask for a key of this computer: only the project's own files are read.
    await expect(call('blink_env_set', { key: 'A', valueFile: '/etc/hosts' })).rejects.toMatchObject({ code: 'OUTSIDE_PROJECT' })
    await expect(call('blink_rag_upload', { collection: 'docs', file: '/etc/hosts' })).rejects.toMatchObject({ code: 'OUTSIDE_PROJECT' })
    expect(changes()).toHaveLength(1)
  })

  it('reveals the one that is asked for', async () => {
    replies[`GET ${VAULT}?reveal=1&key=STRIPE_KEY`] = { body: { secrets: [{ id: 'sec_1', key: 'STRIPE_KEY', value: 'sk_live_1' }] } }
    replies[`GET ${VAULT}?reveal=1&key=NONE`] = { body: { secrets: [] } }
    expect(await call('blink_env_reveal', { key: 'STRIPE_KEY' })).toEqual({ key: 'STRIPE_KEY', value: 'sk_live_1' })
    await expect(call('blink_env_reveal', { key: 'NONE' })).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('exports into a file for this user alone, answers with names, and replaces a file only when told to', async () => {
    const loose = file('OLD=1')
    await call('blink_env_export', { saveTo: loose, replace: true })
    expect(statSync(loose).mode & 0o777).toBe(0o600)
    const saveTo = file(), answer = await call('blink_env_export', { saveTo })
    expect(answer).toMatchObject({ saved_to: saveTo, names: ['STRIPE_KEY', 'PEM'] })
    expect(JSON.stringify(answer)).not.toMatch(/sk_live_1|BEGIN/)
    expect(statSync(saveTo).mode & 0o777).toBe(0o600)
    sent = []
    await expect(call('blink_env_export', { saveTo })).rejects.toMatchObject({ code: 'FILE_EXISTS' })
    expect(sent).toEqual([])
    // What was written reads back as it was, a key over several lines too.
    await call('blink_env_import', { file: saveTo })
    expect(changes().map((s) => s.body)).toEqual([{ key: 'STRIPE_KEY', value: 'sk_live_1' }, { key: 'PEM', value: PEM }])
  })

  it('imports a whole file or nothing, and says which names had a value before', async () => {
    const answer = await call('blink_env_import', { content: 'STRIPE_KEY=sk_live_2\nNEW="a b"\n' })
    expect(answer).toEqual({ saved: ['STRIPE_KEY', 'NEW'], replaced: ['STRIPE_KEY'] })
    sent = []
    await expect(call('blink_env_import', { content: 'GOOD=1\nlower=2\nEMPTY=\n' })).rejects.toThrow(/lower.*EMPTY/)
    await expect(call('blink_env_import', { content: '# nothing' })).rejects.toMatchObject({ code: 'NO_VARIABLES' })
    await expect(call('blink_env_import')).rejects.toMatchObject({ code: 'FILE_NEEDED' })
    expect(sent).toEqual([])
  })

  it('an import that stops says what was saved before it', async () => {
    replies[`POST ${VAULT}`] = (body) => (body.key === 'B' ? { status: 500, body: { error: 'Failed to create secret' } } : { body: { success: true } })
    await expect(call('blink_env_import', { content: 'A=1\nB=2\nC=3' })).rejects.toThrow(/B was not saved. Saved before it: A\./)
    expect(changes()).toHaveLength(2)
  })

  it('deletes by name, after a yes', async () => {
    await expect(call('blink_env_delete', { key: 'STRIPE_KEY' })).rejects.toMatchObject({ code: 'CONFIRMATION_NEEDED' })
    await expect(call('blink_env_delete', { key: 'NONE', confirm: true })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(call('blink_env_delete', { confirm: true })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect(changes()).toEqual([])
    await call('blink_env_delete', { key: 'STRIPE_KEY', confirm: true })
    await call('blink_env_delete', { secretId: 'sec_2', confirm: true })
    expect(changes().map((s) => s.call)).toEqual([`DELETE ${VAULT}/sec_1`, `DELETE ${VAULT}/sec_2`])
  })
})

describe('project keys', () => {
  const KEYS = `/api/project/${APP}/api-keys`
  beforeEach(() => { replies[`POST ${KEYS}/rotate`] = (body) => ({ body: { key: `blnk_${body.type === 'secret' ? 'sk' : 'pk'}_new`, id: 'k1' } }) })

  it('a secret key is replaced only when it is clear where it goes, and after a yes', async () => {
    await expect(call('blink_project_keys_rotate', { type: 'secret', confirm: true })).rejects.toMatchObject({ code: 'SAY_WHERE' })
    await expect(call('blink_project_keys_rotate', { type: 'secret', saveTo: file('there'), confirm: true })).rejects.toMatchObject({ code: 'FILE_EXISTS' })
    await expect(call('blink_project_keys_rotate', { type: 'secret', show: true })).rejects.toThrow('5 more minutes')
    await expect(call('blink_project_keys_rotate', { type: 'publishable' })).rejects.toThrow('stops working at once')
    expect(changes()).toEqual([])
    const saveTo = file(), answer = await call('blink_project_keys_rotate', { type: 'secret', saveTo, confirm: true })
    expect(answer).toMatchObject({ type: 'secret', id: 'k1', saved_to: saveTo })
    expect(JSON.stringify(answer)).not.toContain('blnk_sk_new')
    expect(readFileSync(saveTo, 'utf-8')).toBe('blnk_sk_new\n')
    expect(statSync(saveTo).mode & 0o777).toBe(0o600)
    expect(changes()).toEqual([{ call: `POST ${KEYS}/rotate`, body: { type: 'secret' } }])
  })

  it('a new key is never lost: it is in the answer when the file can’t be written', async () => {
    const blocked = path.join(dir, 'taken-meanwhile')
    replies[`POST ${KEYS}/rotate`] = () => { writeFileSync(blocked, 'x'); return { body: { key: 'blnk_sk_new', id: 'k1' } } }
    const answer = await call('blink_project_keys_rotate', { type: 'secret', saveTo: blocked, confirm: true })
    expect(answer.value).toBe('blnk_sk_new')
    expect(answer.not_saved).toContain('EEXIST')
  })

  it('says so when Blink’s servers don’t take a workspace key for this yet, and where the user can do it', async () => {
    replies[`POST ${KEYS}/rotate`] = { status: 500, body: { error: 'Internal server error' } }
    await expect(call('blink_project_keys_rotate', { type: 'publishable', confirm: true })).rejects.toMatchObject({ code: 'NOT_AVAILABLE_YET', hint: expect.stringContaining(`/project/${APP}/keys`) })
  })

  it('shows the publishable key, which is public', async () => {
    expect(await call('blink_project_keys_rotate', { type: 'publishable', confirm: true })).toMatchObject({ key: 'blnk_pk_new' })
    expect(changes().map((s) => s.body)).toEqual([{ type: 'publishable' }])
  })

  it('a key that encrypts data in the backend stays, and nothing here can say that losing the data is fine', async () => {
    replies[`POST ${KEYS}/rotate`] = { status: 409, body: { error: 'This key encrypts data in the project’s backend.', code: 'KEY_ENCRYPTS_DATA', hint: 'First read the data out and store it again.' } }
    await expect(call('blink_project_keys_rotate', { type: 'secret', show: true, acceptDataLoss: true, confirm: true })).rejects.toMatchObject({ code: 'KEY_ENCRYPTS_DATA', body: { hint: expect.stringContaining('read the data out') } })
    expect(changes().map((s) => s.body)).toEqual([{ type: 'secret' }])
  })

  it('reads the webhook secret, and makes a new one only when asked', async () => {
    replies[`GET ${KEYS}/webhook-secret`] = { body: { secret: 'whsec_1' } }
    replies[`POST ${KEYS}/webhook-secret`] = { body: { secret: 'whsec_2' } }
    await expect(call('blink_project_webhook_secret')).rejects.toMatchObject({ code: 'SAY_WHERE' })
    expect(sent).toEqual([])
    expect(await call('blink_project_webhook_secret', { show: true })).toEqual({ value: 'whsec_1' })
    expect(changes()).toEqual([])
    const saveTo = file()
    await expect(call('blink_project_webhook_secret', { saveTo, renew: true })).rejects.toThrow('24 more hours')
    expect(changes()).toEqual([])
    expect(await call('blink_project_webhook_secret', { saveTo, renew: true, confirm: true })).toEqual({ saved_to: saveTo, renewed: true })
    expect(readFileSync(saveTo, 'utf-8')).toBe('whsec_2\n')
  })
})

describe('knowledge base', () => {
  const RAG = `/api/rag/${APP}`, DOCS = { id: 'col_1', name: 'docs', document_count: 3 }
  beforeEach(() => {
    replies[`GET ${RAG}/collections`] = { body: { collections: [DOCS, { id: 'col_2', name: 'twice' }, { id: 'col_3', name: 'twice' }] } }
    replies[`POST ${RAG}/documents`] = { body: { id: 'doc_new', status: 'pending' } }
    replies[`GET ${RAG}/documents/doc_new`] = { body: { id: 'doc_new', filename: 'guide.md', status: 'ready' } }
  })

  it('uploads text and files, and says when they can be found', async () => {
    expect(await call('blink_rag_upload', { collection: 'docs', content: 'Hello', name: 'guide.md' })).toEqual({ id: 'doc_new', filename: 'guide.md', status: 'ready' })
    await call('blink_rag_upload', { collection: 'col_1', file: file(Buffer.from('%PDF\0'), 'pdf') })
    expect(changes()[0].body).toEqual({ collection_id: 'col_1', filename: 'guide.md', content: 'Hello' })
    expect(changes()[1].body.file).toEqual({ data: Buffer.from('%PDF\0').toString('base64'), content_type: 'application/pdf' })
  })

  it('refuses what it can’t read, a name that fits no or two collections, before anything is sent', async () => {
    await expect(call('blink_rag_upload', { collection: 'docs', file: file(Buffer.from('a\0b'), 'bin') })).rejects.toMatchObject({ code: 'NOT_TEXT' })
    await expect(call('blink_rag_upload', { collection: 'docs' })).rejects.toMatchObject({ code: 'FILE_NEEDED' })
    await expect(call('blink_rag_upload', { collection: 'doc', content: 'a' })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(call('blink_rag_upload', { collection: 'twice', content: 'a' })).rejects.toMatchObject({ code: 'SEVERAL_COLLECTIONS' })
    expect(changes()).toEqual([])
  })

  it('replace deletes earlier versions of that file alone, and only once the new one can be found', async () => {
    const doc = (id: string, filename = 'guide.md', collection_id = 'col_1') => ({ id, filename, collection_id, status: 'ready' })
    // An older server ignores the filter, so other files come back too.
    replies[`GET ${RAG}/documents`] = { body: { documents: [doc('doc_new'), doc('doc_old'), doc('other', 'other.md'), doc('else', 'guide.md', 'col_2')] } }
    expect(await call('blink_rag_upload', { collection: 'docs', content: 'v2', name: 'guide.md', replace: true })).toMatchObject({ status: 'ready', earlier_versions_deleted: 1 })
    expect(changes().slice(1).map((s) => s.call)).toEqual([`DELETE ${RAG}/documents/doc_old`])
    sent = []
    replies[`GET ${RAG}/documents/doc_new`] = { body: { id: 'doc_new', filename: 'guide.md', status: 'error', error_message: 'Insufficient credits' } }
    expect(await call('blink_rag_upload', { collection: 'docs', content: 'v3', name: 'guide.md', replace: true })).toMatchObject({ status: 'error', reason: 'Insufficient credits' })
    expect(changes()).toHaveLength(1)
  })

  it('the same text again is no second document', async () => {
    replies[`POST ${RAG}/documents`] = { status: 409, body: { error: 'Duplicate', existing_id: 'doc_old' } }
    replies[`GET ${RAG}/documents/doc_old`] = { body: { id: 'doc_old', filename: 'guide.md', status: 'ready' } }
    expect(await call('blink_rag_upload', { collection: 'docs', content: 'Hello', name: 'guide.md' })).toEqual({ id: 'doc_old', filename: 'guide.md', status: 'ready', unchanged: true })
    // It is there and could not be read: the version that can be found stays.
    sent = []
    replies[`GET ${RAG}/documents/doc_old`] = { body: { id: 'doc_old', filename: 'guide.md', status: 'error' } }
    expect(await call('blink_rag_upload', { collection: 'docs', content: 'Hello', name: 'guide.md', replace: true })).toMatchObject({ status: 'error', unchanged: true })
    expect(changes()).toHaveLength(1)
  })

  it('lists documents of one collection page by page', async () => {
    await call('blink_rag_documents', { collection: 'docs', status: 'error', limit: 10, offset: 20 })
    expect(sent.at(-1)!.call).toBe(`GET ${RAG}/documents?status=error&limit=10&offset=20&collection_id=col_1`)
  })

  it('deletes a document or a collection after a yes that says what goes', async () => {
    await expect(call('blink_rag_document_delete', { documentId: 'doc_new' })).rejects.toThrow('guide.md')
    await expect(call('blink_rag_collection_delete', { collection: 'docs' })).rejects.toThrow('with its 3 documents')
    expect(changes()).toEqual([])
    await call('blink_rag_document_delete', { documentId: 'doc_new', confirm: true })
    await call('blink_rag_collection_delete', { collection: 'docs', confirm: true })
    expect(changes().map((s) => s.call)).toEqual([`DELETE ${RAG}/documents/doc_new`, `DELETE ${RAG}/collections/col_1`])
  })
})
