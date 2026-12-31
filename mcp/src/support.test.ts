/** The support tools: what each one sends, and what it tells the agent about the answers a key doesn't get. */
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { z } from 'zod'
import { allTools } from './tools/index'

const sent: { method: string; path: string; body?: unknown }[] = []
let reply: unknown
/** By method and path, for a test that needs more than one answer. */
let replies: Record<string, { status?: number; body?: unknown }> = {}
const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'blink-mcp-support-'))), realDir = process.env.BLINK_PROJECT_DIR
const realFetch = globalThis.fetch
const realKey = process.env.BLINK_API_KEY
beforeEach(() => {
  sent.length = 0
  replies = {}
  process.env.BLINK_PROJECT_DIR = dir
  process.env.BLINK_API_KEY = 'blnk_ak_test'
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    const { pathname, search } = new URL(url)
    const raw = init.body instanceof Uint8Array ? new TextDecoder().decode(init.body) : init.body && JSON.parse(String(init.body))
    sent.push({ method: init.method ?? 'GET', path: pathname + search, ...(raw && { body: raw }) })
    const other = replies[`${init.method ?? 'GET'} ${pathname}`]
    return Response.json(other?.body ?? reply, { status: other?.status ?? 200 })
  }) as typeof fetch
})
afterEach(() => {
  globalThis.fetch = realFetch
  if (realKey === undefined) delete process.env.BLINK_API_KEY
  else process.env.BLINK_API_KEY = realKey
  if (realDir === undefined) delete process.env.BLINK_PROJECT_DIR
  else process.env.BLINK_PROJECT_DIR = realDir
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

async function call(name: string, input: Record<string, unknown> = {}): Promise<any> {
  const tool = (allTools as Record<string, unknown>)[name] as { inputSchema: z.ZodType; execute: (input: any) => Promise<unknown> }
  return tool.execute(tool.inputSchema.parse(input))
}

const TICKETS = '/api/v1/support/tickets'
const PAGE = 'https://blink.new/support?support=stk_1'
const thread = { id: 'stk_1', status: 'open', messages: [] as { id: string; from: string; text: string }[], answered: false, only_for_the_person: 0, needs_person: { id: 'np1.x', url: PAGE, why: 'Signed in.', expires_at: null } }

describe('the support tools', () => {
  it('each goes to its route', async () => {
    reply = { ticket: thread }
    await call('blink_support_open', { subject: 'Publish fails', message: 'It answers 502.' })
    await call('blink_support_get', { ticketId: 'stk_1' })
    await expect(call('blink_support_get', { ticketId: '..' })).rejects.toThrow('nothing was sent')
    await call('blink_support_reply', { ticketId: 'stk_1', message: 'Still so.' })
    reply = { tickets: [], next_cursor: null }
    expect(await call('blink_support_list', { cursor: 'stk_9' })).toEqual({ tickets: [], next_cursor: null })
    expect(sent).toEqual([
      { method: 'POST', path: TICKETS, body: { subject: 'Publish fails', message: 'It answers 502.' } },
      { method: 'GET', path: `${TICKETS}/stk_1` },
      { method: 'POST', path: `${TICKETS}/stk_1/messages`, body: { message: 'Still so.' } },
      { method: 'GET', path: `${TICKETS}?limit=20&cursor=stk_9` },
    ])
  })

  it('says to come back for the answer, and where the user reads what a key does not get', async () => {
    reply = { ticket: thread }
    const waiting = await call('blink_support_get', { ticketId: 'stk_1' })
    expect(waiting.next).toContain('blink_support_get')
    expect(waiting.note).toBeUndefined()
    reply = { ticket: { ...thread, answered: true, only_for_the_person: 1 } }
    const answered = await call('blink_support_get', { ticketId: 'stk_1' })
    expect(answered.next).toContain('Tell the user what support says.')
    expect(answered.note).toContain(PAGE)
  })
})

describe('with the permission admin', () => {
  const attachment = { id: 'sup_1', url: 'https://blink.new/api/support/attachments/a/shot.png', filename: 'shot.png', content_type: 'image/png', size: 7 }
  beforeEach(() => {
    writeFileSync(path.join(dir, 'shot.png'), 'picture')
    writeFileSync(path.join(dir, '.env'), 'KEY=1')
    writeFileSync(path.join(dir, 'app.bin'), Buffer.from([1, 0, 2]))
    writeFileSync(path.join(dir, 'deploy.log'), 'text ✓')
    reply = { ticket: thread }
    replies['POST /api/v1/support/uploads'] = { body: { upload: { url: 'https://store.example/put', method: 'PUT', headers: { 'content-type': 'image/png' } }, attachment } }
  })

  it('sends the files, then the message with what Blink answered for them', async () => {
    await call('blink_support_reply', { ticketId: 'stk_1', message: 'Look.', files: ['shot.png'] })
    expect(sent).toEqual([
      { method: 'POST', path: '/api/v1/support/uploads', body: { filename: 'shot.png', content_type: 'image/png', size: 7, ticket_id: 'stk_1' } },
      { method: 'PUT', path: '/put', body: 'picture' },
      { method: 'POST', path: `${TICKETS}/stk_1/messages`, body: { message: 'Look.', attachments: [attachment] } },
    ])
  })

  it('sends nothing for a hidden file or one outside the project, and no message for one that did not arrive', async () => {
    const open = (file: string) => call('blink_support_open', { subject: 'x', message: 'y', files: ['shot.png', file] })
    await expect(open('.env')).rejects.toMatchObject({ code: 'HIDDEN_FILE' })
    await expect(open('/etc/hosts')).rejects.toMatchObject({ code: 'OUTSIDE_PROJECT' })
    await expect(open('app.bin')).rejects.toMatchObject({ code: 'FILE_NOT_TAKEN' })
    expect(sent).toEqual([])
    replies['PUT /put'] = { status: 403 }
    await expect(open('shot.png')).rejects.toThrow('the message was not sent either')
    expect(sent.some((s) => s.path === TICKETS)).toBe(false)
  })

  it('a log goes as plain text, with its size in bytes; general help is called that', async () => {
    reply = { ticket: { ...thread, answered: true, about_account: false } }
    expect((await call('blink_support_open', { subject: 'x', message: 'y', files: ['deploy.log'] })).next).toContain('general help')
    expect(sent[0]!.body).toMatchObject({ filename: 'deploy.log', content_type: 'text/plain', size: 8 })
  })

  it('gives the user the page for a question that only they can ask, and nothing to wait for', async () => {
    replies[`POST ${TICKETS}`] = { status: 403, body: { error: 'Only signed in.', code: 'SUPPORT_ACCOUNT_NEEDS_PERSON', needs_person: { url: PAGE, why: 'Support speaks of the whole account.' } } }
    const asked = await call('blink_support_open', { subject: 'Two charges', message: 'Why?', account: true })
    expect(asked).toMatchObject({ needs_person: { url: PAGE }, next: expect.stringContaining('Nothing was sent from here') })
  })

  it('a question about the account, or one that goes on from another ticket, is a ticket of its own', async () => {
    await call('blink_support_open', { subject: 'Two charges', message: 'Why?', account: true, aboutTicket: 'stk_1' })
    expect(sent).toEqual([{ method: 'POST', path: TICKETS, body: { subject: 'Two charges', message: 'Why?', account: true, about_ticket: 'stk_1' } }])
    await expect(call('blink_support_reply', { ticketId: 'stk_1', message: 'x', account: true })).rejects.toThrow('account')
  })

  it('where the user writes, it names the tool that opens another ticket, and never says to solve this one', async () => {
    const refusal = { status: 409, body: { error: 'Open a new one with about_ticket: "stk_1". POST /api/v1/support/tickets opens it.', code: 'SUPPORT_OPEN_A_NEW_TICKET' } }
    replies[`POST ${TICKETS}/stk_1/messages`] = refusal
    replies[`PATCH ${TICKETS}/stk_1`] = refusal
    const refused = { code: 'SUPPORT_OPEN_A_NEW_TICKET', message: expect.not.stringMatching(/about_ticket|POST/), hint: expect.stringContaining('aboutTicket: "stk_1"') }
    await expect(call('blink_support_reply', { ticketId: 'stk_1', message: 'x' })).rejects.toMatchObject(refused)
    await expect(call('blink_support_solve', { ticketId: 'stk_1', seen: 'msg_1' })).rejects.toMatchObject(refused)
    reply = { ticket: { ...thread, answered: true, opened_with: 'person', messages: [{ id: 'msg_1', from: 'support', text: 'Hello' }] } }
    const theirs = await call('blink_support_get', { ticketId: 'stk_1' })
    expect(theirs.next).toContain('you only read it')
    expect(theirs.next).not.toContain('blink_support_solve')
  })

  it('solve names the message that was read, and a newer one keeps the ticket open', async () => {
    reply = { ticket: { ...thread, status: 'closed' } }
    expect(await call('blink_support_solve', { ticketId: 'stk_1', seen: 'msg_1' })).toMatchObject({ status: 'closed' })
    expect(sent).toEqual([{ method: 'PATCH', path: `${TICKETS}/stk_1`, body: { status: 'closed', seen: 'msg_1' } }])
    reply = { ticket: { ...thread, answered: true, messages: [{ id: 'msg_2', from: 'support', text: 'One more thing.' }] } }
    expect(await call('blink_support_solve', { ticketId: 'stk_1', seen: 'msg_1' })).toMatchObject({ closed: false, next: expect.stringContaining('something newer') })
  })

  it('list with all: true asks for the tickets of the person too, and a ticket Blink closed says why', async () => {
    reply = { tickets: [], next_cursor: null }
    await call('blink_support_list', { all: true })
    expect(sent[0]!.path).toBe(`${TICKETS}?limit=20&all=true`)
    reply = { ticket: { ...thread, status: 'closed', closed_as: 'spam', note: 'Blink took this for spam.' } }
    expect(await call('blink_support_get', { ticketId: 'stk_1' })).toMatchObject({ note: 'Blink took this for spam.', next: 'Tell the user what the note says.' })
  })
})
