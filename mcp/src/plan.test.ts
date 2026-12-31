/** The plan and the bill: what each tool sends, that nothing is bought without a yes, and how a person's decision is heard. */
import { afterEach, beforeEach, describe, expect, it, spyOn } from 'bun:test'
import type { z } from 'zod'
import { failure } from './lib/answer'
import { allTools } from './tools/index'

type Sent = { method: string; path: string; body?: any }
type Reply = { status?: number; body: unknown }
const sent: Sent[] = []
let replies: Record<string, Reply | (() => Reply)> = {}
const realFetch = globalThis.fetch
const realKey = process.env.BLINK_API_KEY
let timers: { mockRestore: () => void }

const QUOTE = { id: 'pur_q', status: 'quoted', what: 'Blink Pro plan, one month', total_usd: 50, then: { price_usd: 50, every: 'month' }, credits: 200, credits_every: 'week' }
const DONE = { ...QUOTE, id: 'pur_1', status: 'completed', result: { plan: 'pro', renews_at: '2027-01-30T10:00:00.000Z' } }
const YES = { confirm: true, maxPriceUsd: 50, requestId: 'req-12345678' }
const QUOTED = 'POST /api/v1/plan/quote', BUY = 'POST /api/v1/plan/purchases', LINK = 'POST /api/v1/plan/link', CARDS = 'POST /api/v1/billing/cards'
const person = (code: string, id: string): Reply => ({ status: 409, body: { error: 'A person is needed.', code, needs_person: { id, url: `https://blink.new/${id}`, why: 'The owner decides.', expires_at: null } } })

beforeEach(() => {
  timers = spyOn(globalThis, 'setTimeout').mockImplementation(((run: () => void) => { run(); return 0 }) as never)
  sent.length = 0
  process.env.BLINK_API_KEY = 'blnk_ak_test'
  replies = { [QUOTED]: { body: QUOTE }, [BUY]: { body: DONE } }
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    const { pathname, search } = new URL(url), method = init.method ?? 'GET'
    sent.push({ method, path: pathname + search, ...(init.body ? { body: JSON.parse(String(init.body)) } : {}) })
    const found = replies[`${method} ${pathname}`]
    const reply = (typeof found === 'function' ? found() : found) ?? { body: { ok: true } }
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
/** What the client reads when a person is needed. */
const asked = async (name: keyof typeof allTools, input: Record<string, unknown>) => failure(await refused(name, input)).structuredContent as { needs_person: { id: string; url: string }; next: string }

describe('blink_plan_upgrade', () => {
  it('gives the price first, now and later, and buys nothing', async () => {
    const answer = await call('blink_plan_upgrade', { plan: 'pro' })
    expect(answer).toMatchObject({ bought: false, quote: { total_usd: 50, then: { price_usd: 50, every: 'month' } } })
    expect(answer.next).toContain('maxPriceUsd: 50.00')
    expect(sent).toEqual([{ method: 'POST', path: '/api/v1/plan/quote', body: { plan: 'pro' } }])
  })
  it('buys at the price and under the id the user agreed to', async () => {
    expect(await call('blink_plan_upgrade', { plan: 'max', credits: 1200, interval: 'year', ...YES })).toMatchObject({ bought: true, charged_usd: 50, renews_at: '2027-01-30T10:00:00.000Z' })
    expect(sent).toEqual([{ method: 'POST', path: '/api/v1/plan/purchases', body: { plan: 'max', credits: 1200, interval: 'year', max_price_usd: 50, request_id: 'req-12345678' } }])
  })
  it('a yes without a price or an id sends nothing', async () => {
    expect((await refused('blink_plan_upgrade', { plan: 'pro', confirm: true })).message).toContain('maxPriceUsd and requestId')
    expect(sent).toEqual([])
  })
  it('a person pays in between: the same input goes on with the same purchase', async () => {
    replies[BUY] = person('PAYMENT_NEEDS_PERSON', 'np1.pay')
    const { needs_person: step, next } = await asked('blink_plan_upgrade', { plan: 'pro', ...YES })
    expect(step.url).toBe('https://blink.new/np1.pay')
    expect(next).toEndWith('call this tool again with the same input.')
    replies[BUY] = { body: DONE }
    expect(await call('blink_plan_upgrade', { plan: 'pro', ...YES })).toMatchObject({ bought: true })
    expect(new Set(sent.map(({ body }) => body.request_id))).toEqual(new Set(['req-12345678']))
  })
  it('a plan that ends is kept first: that link belongs to another step, so nothing is sent back', async () => {
    replies[QUOTED] = person('PLAN_NEEDS_PERSON', 'np1.resume')
    expect((await asked('blink_plan_upgrade', { plan: 'pro' })).next).not.toContain('asked')
  })
})

describe('what the owner decides', () => {
  it('cancel is a link, and the next call asks how that very step came out', async () => {
    replies[LINK] = person('PLAN_NEEDS_PERSON', 'np1.cancel')
    expect((await asked('blink_plan_link', { step: 'cancel' })).next).toContain('with the same input and asked: "np1.cancel"')
    replies[LINK] = { body: { plan: { id: 'pro', status: 'active' } } }
    expect(await call('blink_plan_link', { step: 'cancel', asked: 'np1.cancel' })).toEqual({ plan: { id: 'pro', status: 'active' } })
    expect(sent.at(-1)!.body).toEqual({ step: 'cancel', asked: 'np1.cancel' })
  })
  it.each([['blink_plan_link', { step: 'cancel' }, LINK], ['blink_billing_cards', { do: 'add' }, CARDS]] as const)('%s: a permission or a network that a person allows is never taken for the decision', async (name, input, route) => {
    for (const code of ['PERMISSION_NEEDS_PERSON', 'CREDENTIAL_NETWORK_BLOCKED']) {
      replies[route] = person(code, 'np1.other')
      expect((await asked(name, input)).next).toEndWith('call this tool again with the same input.')
    }
  })
  it('a card: a link, for the one that pays or the backup', async () => {
    replies[CARDS] = person('CARD_NEEDS_PERSON', 'np1.card')
    expect((await asked('blink_billing_cards', { do: 'add', backup: true })).next).toContain('asked: "np1.card"')
    await refused('blink_billing_cards', { do: 'add' })
    expect(sent.map(({ body }) => body)).toEqual([{ use: 'backup' }, { use: 'pays' }])
  })
})

describe('the bill', () => {
  it('reads a page at a time', async () => {
    await call('blink_billing_invoices', { limit: 5, cursor: 'in_9' })
    await call('blink_billing_purchases')
    expect(sent.map(({ path }) => path)).toEqual(['/api/v1/billing/invoices?limit=5&cursor=in_9', '/api/v1/billing/purchases'])
  })
  it('pays the newest open invoice or the one that is named, the amount first', async () => {
    for (const id of ['open', 'in_1']) Object.assign(replies, { [`POST /api/v1/billing/invoices/${id}/quote`]: { body: { ...QUOTE, what: 'Invoice' } }, [`POST /api/v1/billing/invoices/${id}/purchases`]: { body: DONE } })
    expect(await call('blink_billing_pay')).toMatchObject({ bought: false })
    expect(await call('blink_billing_pay', { invoiceId: 'in_1', ...YES })).toMatchObject({ bought: true })
    expect(sent.map(({ path }) => path)).toEqual(['/api/v1/billing/invoices/open/quote', '/api/v1/billing/invoices/in_1/purchases'])
  })
  it('details: shows them, or changes only what is given', async () => {
    await call('blink_billing_details')
    await call('blink_billing_details', { email: 'bills@acme.com', addTaxId: { type: 'eu_vat', value: 'DE123456789' } })
    expect(sent).toEqual([{ method: 'GET', path: '/api/v1/billing/details' }, { method: 'PATCH', path: '/api/v1/billing/details', body: { email: 'bills@acme.com', add_tax_id: { type: 'eu_vat', value: 'DE123456789' } } }])
  })
  it('the backup card goes only after a yes', async () => {
    expect((await refused('blink_billing_cards', { do: 'remove_backup' })).code).toBe('CONFIRMATION_NEEDED')
    expect(sent).toEqual([])
    await call('blink_billing_cards', { do: 'remove_backup', confirm: true })
    expect(sent).toEqual([{ method: 'DELETE', path: '/api/v1/billing/cards/backup' }])
  })
})

it('no tool names a smaller plan, an offer or a pause to choose', () => {
  const words = Object.entries(allTools).filter(([name]) => /^blink_(plan|billing)/.test(name)).map(([, { description }]) => description).join(' ')
  expect(words).not.toMatch(/downgrade|smaller|cheaper|discount|offer/i)
})
