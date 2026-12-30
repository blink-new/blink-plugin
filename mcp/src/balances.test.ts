import { afterEach, beforeEach, describe, expect, it, spyOn } from 'bun:test'
import type { z } from 'zod'
import { allTools } from './tools/index'

type Sent = { method: string; path: string; body?: any }
type Reply = { status?: number; body: unknown }
const sent: Sent[] = []
let replies: Record<string, Reply | (() => Reply)> = {}
const realFetch = globalThis.fetch
const realKey = process.env.BLINK_API_KEY
let timers: { mockRestore: () => void }

const QUOTE = { id: 'pur_q', status: 'quoted', what: 'Blink AI balance: $25 plus a $1.38 fee', total_usd: 26.38 }
const DONE = { ...QUOTE, id: 'pur_1', status: 'completed', result: { added_usd: 25, workspace_id: 'w1' } }
const ADD = 'POST /api/v1/ai-balance/purchases'
const YES = { amountUsd: 25, confirm: true, maxPriceUsd: 26.38, requestId: 'req-12345678' }

beforeEach(() => {
  timers = spyOn(globalThis, 'setTimeout').mockImplementation(((run: () => void) => { run(); return 0 }) as never)
  sent.length = 0
  process.env.BLINK_API_KEY = 'blnk_ak_test'
  replies = { 'POST /api/v1/ai-balance/quote': { body: QUOTE }, [ADD]: { body: DONE } }
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    const { pathname, search } = new URL(url), method = init.method ?? 'GET'
    sent.push({ method, path: pathname + search, ...(init.body ? { body: JSON.parse(String(init.body)) } : {}) })
    const found = replies[`${method} ${pathname}`]
    const reply = (typeof found === 'function' ? found() : found) ?? { body: {} }
    return Response.json(reply.body, { status: reply.status ?? 200 })
  }) as typeof fetch
})
afterEach(() => {
  timers.mockRestore()
  globalThis.fetch = realFetch
  if (realKey === undefined) delete process.env.BLINK_API_KEY
  else process.env.BLINK_API_KEY = realKey
})

async function call(name: keyof typeof allTools, input: Record<string, unknown> = {}): Promise<any> {
  const tool = allTools[name] as { inputSchema: z.ZodType; execute: (input: any) => Promise<unknown> }
  return tool.execute(tool.inputSchema.parse(input))
}
const refused = (name: keyof typeof allTools, input: Record<string, unknown>) => call(name, input).then(() => { throw new Error('did not fail') }, (error: any) => error)

describe('adding to a balance', () => {
  it('gives the price first and buys nothing', async () => {
    const answer = await call('blink_ai_balance_add', { amountUsd: 25 })
    expect(answer).toMatchObject({ bought: false, quote: { total_usd: 26.38 }, next: expect.stringContaining('maxPriceUsd: 26.38') })
    expect(sent.map((s) => s.path)).toEqual(['/api/v1/ai-balance/quote'])
  })

  it('buys with the user’s yes at the price they saw, and a repeated call sends the very same', async () => {
    expect(await call('blink_ai_balance_add', YES)).toMatchObject({ bought: true, purchaseId: 'pur_1', charged_usd: 26.38, added_usd: 25 })
    await call('blink_ai_balance_add', YES)
    expect(sent).toEqual(Array(2).fill({ method: 'POST', path: '/api/v1/ai-balance/purchases', body: { amount_usd: 25, max_price_usd: 26.38, request_id: 'req-12345678' } }))
  })

  it('a yes without a price or an id buys nothing', async () => {
    expect((await refused('blink_credits_buy', { amountUsd: 40, confirm: true })).message).toContain('Nothing was bought')
    expect(sent).toEqual([])
  })

  it('looks until it is there; when nobody knows, it says so and never that it is bought', async () => {
    let looks = 0
    replies[ADD] = { body: { ...DONE, status: 'processing' } }
    replies['GET /api/v1/purchases/pur_1'] = () => ({ body: ++looks < 3 ? { ...DONE, status: 'processing' } : DONE })
    expect(await call('blink_ai_balance_add', YES)).toMatchObject({ bought: true })
    const now = spyOn(Date, 'now')
    let at = 0
    now.mockImplementation(() => (at += 10_000))
    replies['GET /api/v1/purchases/pur_1'] = { body: { ...DONE, status: 'processing' } }
    const open = await call('blink_ai_balance_add', YES)
    now.mockRestore()
    expect(open).toMatchObject({ bought: false, status: 'processing', next: expect.stringContaining('do not start another one') })
  })

  it('asked for again a moment later: says what is there and since when, how to buy it once more, and buys nothing', async () => {
    replies['POST /api/v1/ai-balance/quote'] = { status: 409, body: { error: 'It was paid already.', code: 'ALREADY_ADDED', details: { purchase: { ...DONE, delivered_at: '2026-12-30T21:00:00.000Z' } } } }
    expect(await call('blink_ai_balance_add', { amountUsd: 25 })).toMatchObject({ bought: false, already: true, purchaseId: 'pur_1', bought_at: '2026-12-30T21:00:00.000Z', added_usd: 25, next: expect.stringContaining('again: "pur_1"') })
    await call('blink_ai_balance_add', { ...YES, again: 'pur_1' })
    expect(sent.at(-1)).toMatchObject({ path: '/api/v1/ai-balance/purchases', body: { again: 'pur_1' } })
  })

  it('one that went back is an error with its reason', async () => {
    replies[ADD] = { status: 409, body: { ...DONE, status: 'refunded', error: 'Your money went back.', code: 'PURCHASE_FAILED' } }
    expect((await refused('blink_ai_balance_add', YES)).message).toContain('Your money went back.')
  })

  it('on the Free plan the plans are told first', async () => {
    replies['POST /api/v1/credits/quote'] = { body: { ...QUOTE, plans_first: { why: 'A plan comes with credits.', url: 'https://developers.blink.new/usage' } } }
    expect(await call('blink_credits_buy', { amountUsd: 40 })).toMatchObject({ quote: { plans_first: { why: 'A plan comes with credits.' } }, next: expect.stringMatching(/^This workspace is on the Free plan/) })
  })

  it.each([12.5, 0, -5])('takes whole dollars, not %s', async (amountUsd) => {
    expect((await refused('blink_ai_balance_add', { amountUsd })).name).toBe('ZodError')
  })
})

describe('automatic reload', () => {
  it('reads without a word, and sends only what was named', async () => {
    await call('blink_credits_reload')
    await call('blink_credits_reload', { on: true, amountUsd: 80, maxMonthlyUsd: null })
    await call('blink_ai_balance_reload', { on: false })
    expect(sent).toEqual([
      { method: 'GET', path: '/api/v1/credits/reload' },
      { method: 'PUT', path: '/api/v1/credits/reload', body: { enabled: true, amount_usd: 80, max_monthly_usd: null } },
      { method: 'PUT', path: '/api/v1/ai-balance/reload', body: { enabled: false } },
    ])
  })

  it('amounts without on: true change nothing', async () => {
    for (const input of [{ amountUsd: 80 }, { on: false, belowUsd: 5 }]) expect((await refused('blink_ai_balance_reload', input)).message).toContain('Nothing was changed')
    expect(sent).toEqual([])
  })
})

it('a project an agent started: whether it may spend credits, and letting it', async () => {
  replies['GET /api/project/todo-u0ab12cd34/credits'] = { body: { off: true } }
  replies['POST /api/project/todo-u0ab12cd34/credits'] = { body: { off: false } }
  expect(await call('blink_project_credits', { projectId: 'todo-u0ab12cd34' })).toEqual({ projectId: 'todo-u0ab12cd34', credits_on: false })
  expect(await call('blink_project_credits', { projectId: 'todo-u0ab12cd34', on: true })).toEqual({ projectId: 'todo-u0ab12cd34', credits_on: true })
})

it('everybody’s use: by person, or everyone with the other splits', async () => {
  replies['GET /api/usage/by-person'] = { body: { data: [{ user_id: 'u1', name: 'Maya', credits: 3 }] } }
  replies['GET /api/usage/daily'] = { body: { data: [] } }
  await call('blink_usage', { by: 'person', since: '2026-12-01' })
  await call('blink_usage', { by: 'day', since: '2026-12-01', everyone: true })
  await call('blink_usage', { everyone: true })
  await call('blink_usage', { by: 'day', since: '2026-12-01' })
  expect(sent.map((s) => s.path.includes('scope=workspace'))).toEqual([true, true, true, false])
})
