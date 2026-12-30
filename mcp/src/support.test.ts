/** The support tools: what each one sends, and what it tells the agent about the answers a key doesn't get. */
import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import type { z } from 'zod'
import { allTools } from './tools/index'

const sent: { method: string; path: string; body?: unknown }[] = []
let reply: unknown
const realFetch = globalThis.fetch
const realKey = process.env.BLINK_API_KEY
beforeEach(() => {
  sent.length = 0
  process.env.BLINK_API_KEY = 'blnk_ak_test'
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    const { pathname, search } = new URL(url)
    sent.push({ method: init.method ?? 'GET', path: pathname + search, ...(init.body && { body: JSON.parse(String(init.body)) }) })
    return Response.json(reply)
  }) as typeof fetch
})
afterEach(() => {
  globalThis.fetch = realFetch
  if (realKey === undefined) delete process.env.BLINK_API_KEY
  else process.env.BLINK_API_KEY = realKey
})

async function call(name: string, input: Record<string, unknown> = {}): Promise<any> {
  const tool = (allTools as Record<string, unknown>)[name] as { inputSchema: z.ZodType; execute: (input: any) => Promise<unknown> }
  return tool.execute(tool.inputSchema.parse(input))
}

const TICKETS = '/api/v1/support/tickets'
const PAGE = 'https://blink.new/support?support=stk_1'
const thread = { id: 'stk_1', messages: [], answered: false, only_for_the_person: 0, needs_person: { id: 'np1.x', url: PAGE, why: 'Signed in.', expires_at: null } }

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
    expect(answered.next).toBe('Tell the user what support says.')
    expect(answered.note).toContain(PAGE)
  })
})
