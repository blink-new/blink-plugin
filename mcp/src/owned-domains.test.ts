import { afterEach, beforeEach, describe, expect, it, spyOn } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { z } from 'zod'
import { failure } from './lib/answer'
import { allTools } from './tools/index'

type Sent = { method: string; path: string; body?: any }
type Reply = { status?: number; body: unknown }
const APP = 'shop-a1b2c3d4'
const sent: Sent[] = []
let replies: Record<string, Reply | (() => Reply)> = {}
const realFetch = globalThis.fetch
const realKey = process.env.BLINK_API_KEY
let timers: { mockRestore: () => void }

const QUOTE = { id: 'pur_q', status: 'quoted', what: 'Domain: acme.com (1 year)', total_usd: 14.3 }
const DONE = { ...QUOTE, id: 'pur_1', status: 'completed', result: { state: 'registered', expires_at: '2027-12-30T10:00:00.000Z', owner_must_confirm_email: true } }
const ON_ITS_WAY = { ...DONE, status: 'processing', result: { state: 'registering' } }
const BUY = 'POST /api/v1/domains/purchases'
const YES = { confirm: true, maxPriceUsd: 14.3, requestId: 'req-12345678' }

beforeEach(() => {
  // Waiting for the registry takes no time here.
  timers = spyOn(globalThis, 'setTimeout').mockImplementation(((run: () => void) => { run(); return 0 }) as never)
  sent.length = 0
  process.env.BLINK_API_KEY = 'blnk_ak_test'
  replies = {
    'POST /api/v1/domains/quote': { body: QUOTE }, [BUY]: { body: DONE },
    'GET /api/domains/my': { body: {
      domains: [{ id: 'pdom_1', domain: 'example.com', status: 'active', expiration_date: '2027-03-01T00:00:00Z' }],
      orders: [{ id: 'dord_1', domain: 'fresh.com', status: 'in_review' }, { id: 'dord_2', domain: 'unpaid.com', status: 'pending' }],
      transfers: [{ id: 'dtr_1', domain: 'moving.com', status: 'processing' }],
    } },
  }
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    const { pathname, search } = new URL(url), method = init.method ?? 'GET'
    sent.push({ method, path: pathname + search, ...(init.body ? { body: JSON.parse(String(init.body)) } : {}) })
    const found = replies[`${method} ${pathname}`]
    const reply = (typeof found === 'function' ? found() : found) ?? { body: { success: true } }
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
const purchases = () => sent.filter((s) => s.path === '/api/v1/domains/purchases')
const changes = () => sent.filter((s) => s.method !== 'GET')

describe('buying a domain', () => {
  it('gives the price first, and buys nothing', async () => {
    const answer = await call('blink_domains_purchase', { domain: 'Acme.com' })
    expect(answer).toMatchObject({ bought: false, quote: { total_usd: 14.3 } })
    expect(answer.next).toContain('maxPriceUsd: 14.30')
    expect(sent).toEqual([{ method: 'POST', path: '/api/v1/domains/quote', body: { action: 'buy', domain: 'acme.com', years: 1, auto_renew: true } }])
  })

  it('buys at the price and under the id the user agreed to, and asks for no new price', async () => {
    const answer = await call('blink_domains_purchase', { domain: 'acme.com', years: 2, autoRenew: false, whoisPrivacy: false, ...YES })
    expect(sent).toEqual([{ method: 'POST', path: '/api/v1/domains/purchases', body: { action: 'buy', domain: 'acme.com', years: 2, auto_renew: false, whois_privacy: false, max_price_usd: 14.3, request_id: 'req-12345678' } }])
    expect(answer).toMatchObject({ bought: true, registeredUntil: '2027-12-30' })
    expect(answer.next).toContain('within 15 days')
  })

  it('refuses a yes without a price or an id, before anything is sent', async () => {
    expect((await refused('blink_domains_purchase', { domain: 'acme.com', confirm: true })).message).toContain('maxPriceUsd and requestId')
    expect(sent).toEqual([])
  })

  it('waits for the registry, then connects the project', async () => {
    let looks = 0
    replies[BUY] = { status: 202, body: ON_ITS_WAY }
    replies['GET /api/v1/purchases/pur_1'] = () => ({ body: ++looks < 3 ? ON_ITS_WAY : DONE })
    replies['GET /api/domains/my'] = { body: { domains: [{ id: 'pdom_9', domain: 'acme.com', status: 'active' }] } }
    expect(await call('blink_domains_purchase', { domain: 'acme.com', projectId: APP, ...YES })).toMatchObject({ bought: true, connected: true })
    expect(looks).toBe(3)
    expect(changes().at(-1)).toEqual({ method: 'POST', path: '/api/domains/connect', body: { domainId: 'pdom_9', projectId: APP } })
  })

  it('a project it could not be connected to is no failed purchase', async () => {
    replies['GET /api/domains/my'] = { body: { domains: [{ id: 'pdom_9', domain: 'acme.com', status: 'active' }] } }
    replies['POST /api/domains/connect'] = { status: 500, body: { error: 'The DNS is busy' } }
    const answer = await call('blink_domains_purchase', { domain: 'acme.com', projectId: APP, ...YES })
    expect(answer).toMatchObject({ bought: true, connected: false })
    expect(answer.why).toContain('The DNS is busy')
  })

  it('says that a review takes days, and connects nothing yet', async () => {
    replies[BUY] = { status: 202, body: { ...DONE, status: 'processing', result: { state: 'in_review' } } }
    expect(await call('blink_domains_purchase', { domain: 'acme.com', projectId: APP, ...YES })).toMatchObject({ bought: false, status: 'in_review' })
    expect(sent).toHaveLength(1)
  })

  it('fails when the registry says no, with its reason', async () => {
    replies[BUY] = { status: 202, body: ON_ITS_WAY }
    replies['GET /api/v1/purchases/pur_1'] = { body: { ...DONE, status: 'failed', error: 'The postal code is wrong. Nothing was charged.' } }
    expect((await refused('blink_domains_purchase', { domain: 'acme.com', ...YES })).message).toBe('The postal code is wrong. Nothing was charged.')
  })

  it('hands on the link where a person is needed', async () => {
    replies[BUY] = { status: 409, body: { error: 'Who is it?', code: 'DOMAIN_CONTACT_NEEDED', needs_person: { id: 'np1.x', url: 'https://cloud.blink.new/domain-contact?workspace=w', why: 'Who is it?' } } }
    const answer = failure(await refused('blink_domains_purchase', { domain: 'acme.com', ...YES }))
    expect(answer.isError).toBeUndefined()
    expect(answer.structuredContent?.needs_person).toMatchObject({ url: 'https://cloud.blink.new/domain-contact?workspace=w' })
  })
})

describe('renewing', () => {
  it('pays one more year, and a second one on the same day only when asked', async () => {
    await call('blink_domains_renew', { domain: 'example.com', ...YES })
    await call('blink_domains_renew', { domain: 'example.com', again: '2028-03-14T23:59:59.000Z', ...YES })
    await expect(call('blink_domains_renew', { domain: 'example.com', again: true, ...YES })).rejects.toThrow()
    expect(purchases().map(({ body }) => [body.action, body.again])).toEqual([['renew', undefined], ['renew', '2028-03-14']])
  })

  it('is switched on or off for the domain it names', async () => {
    expect(await call('blink_domains_auto_renew', { domain: 'example.com', on: false })).toEqual({ domain: 'example.com', autoRenew: false, paidUntil: '2027-03-01' })
    expect(changes()).toEqual([{ method: 'PATCH', path: '/api/domains/my/pdom_1', body: { auto_renew: false } }])
  })
})

describe('moving a domain', () => {
  it('needs no code for the price, and buys nothing without one', async () => {
    expect(await call('blink_domains_transfer_in', { domain: 'other.com' })).toMatchObject({ started: false, quote: { total_usd: 14.3 } })
    expect((await refused('blink_domains_transfer_in', { domain: 'other.com', ...YES })).code).toBe('TRANSFER_CODE_NEEDED')
    expect(purchases()).toEqual([])
  })

  it('reads the code from a file, sends it with the purchase only, and never answers with it', async () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'blink-code-')), before = process.env.BLINK_PROJECT_DIR
    process.env.BLINK_PROJECT_DIR = folder
    try {
      const file = path.join(folder, 'code.txt')
      writeFileSync(file, 'SECRET-code-1\n')
      const answer = await call('blink_domains_transfer_in', { domain: 'other.com', authCodeFile: file, ...YES })
      expect(answer.started).toBe(true)
      expect(purchases()[0].body.auth_code).toBe('SECRET-code-1')
      expect(JSON.stringify(answer)).not.toContain('SECRET')
      writeFileSync(file, 'AWS_KEY=abc\nOTHER=def\n')
      expect((await refused('blink_domains_transfer_in', { domain: 'other.com', authCodeFile: file, ...YES })).code).toBe('TRANSFER_CODE_NEEDED')
      expect(purchases()).toHaveLength(1)
      expect((await refused('blink_domains_transfer_in', { domain: 'other.com', authCodeFile: '/etc/hostname', ...YES })).code).toBe('OUTSIDE_PROJECT')
    } finally {
      if (before === undefined) delete process.env.BLINK_PROJECT_DIR
      else process.env.BLINK_PROJECT_DIR = before
      rmSync(folder, { recursive: true })
    }
  })

  it('away: the code goes to the owner, and a registrar that sent none is a failure', async () => {
    expect(await call('blink_domains_transfer_out', { domain: 'example.com' })).toMatchObject({ code_sent_to_owner: true })
    replies['POST /api/domains/my/pdom_1/transfer'] = { body: { success: false, message: 'We could not unlock the domain' } }
    expect((await refused('blink_domains_transfer_out', { domain: 'example.com' })).message).toBe('We could not unlock the domain')
  })
})

describe('what is on its way', () => {
  it('is asked for at the registry, an order and a transfer each at their own address', async () => {
    await call('blink_domains_order', { domain: 'Fresh.com' })
    await call('blink_domains_order', { domain: 'moving.com' })
    expect(changes().map((s) => s.path)).toEqual(['/api/domains/orders/dord_1/recheck', '/api/domains/transfer/dtr_1/recheck'])
    expect((await refused('blink_domains_order', { domain: 'else.com' })).code).toBe('ORDER_NOT_FOUND')
  })

  it('is called off only while it is not paid', async () => {
    expect((await refused('blink_domains_order', { domain: 'fresh.com', cancel: true })).code).toBe('ORDER_PAID')
    await call('blink_domains_order', { domain: 'unpaid.com', cancel: true })
    expect(changes()).toEqual([{ method: 'DELETE', path: '/api/domains/orders/dord_2' }])
  })

  it('purchases are listed, and one is called off by its id', async () => {
    await call('blink_purchases')
    await call('blink_purchases', { cancelId: 'pur_1' })
    expect(sent).toEqual([{ method: 'GET', path: '/api/v1/purchases' }, { method: 'DELETE', path: '/api/v1/purchases/pur_1' }])
  })
})

describe('the owner', () => {
  it('nothing given only looks, and says how to save one', async () => {
    replies['GET /api/domains/contact'] = { body: { saved: false } }
    expect((await call('blink_domains_contact')).next).toContain('cloud.blink.new/domain-contact')
    expect(changes()).toEqual([])
  })

  it('is saved under the names the server knows', async () => {
    await call('blink_domains_contact', { firstName: 'Ada', lastName: 'Lovelace', postalCode: 'SW1Y 4JH', country: 'GB' })
    expect(changes()).toEqual([{ method: 'PUT', path: '/api/domains/contact', body: { first_name: 'Ada', last_name: 'Lovelace', postal_code: 'SW1Y 4JH', country: 'GB' } }])
  })

  it('of one domain: seen, asked again, changed', async () => {
    await call('blink_domains_owner', { domain: 'example.com' })
    await call('blink_domains_owner', { domain: 'example.com', resend: true })
    await call('blink_domains_owner', { domain: 'example.com', newEmail: 'new@acme.com' })
    expect(sent.filter((s) => s.path !== '/api/domains/my')).toEqual([
      { method: 'GET', path: '/api/domains/my/pdom_1/verify' }, { method: 'POST', path: '/api/domains/my/pdom_1/verify' },
      { method: 'PUT', path: '/api/domains/my/pdom_1/registrant-email', body: { email: 'new@acme.com' } },
    ])
  })
})

describe('DNS records', () => {
  const DNS = '/api/domains/my/pdom_1/dns'
  const change = (input: Record<string, unknown>) => call('blink_domains_dns_change', { domain: 'example.com', ...input })
  beforeEach(() => {
    replies[`GET ${DNS}`] = { body: { records: [{ type: 'A', name: '', value: '1.1.1.1' }, { type: 'MX', name: '', value: 'a.mail.com', priority: 1 }, { type: 'MX', name: '', value: 'b.mail.com', priority: 5 }, { type: 'CNAME', name: 'www', value: 'x.example.net' }] } }
  })

  it('adds one, for the domain itself with @', async () => {
    await change({ action: 'add', type: 'MX', name: '@', value: 'c.mail.com', priority: 10 })
    expect(changes()).toEqual([{ method: 'POST', path: DNS, body: { type: 'MX', name: '', value: 'c.mail.com', priority: 10 } }])
  })

  it('changes the one that is there, and says what it was', async () => {
    expect(await change({ action: 'update', type: 'CNAME', name: 'www', value: 'y.example.net' })).toMatchObject({ from: { value: 'x.example.net' }, to: { value: 'y.example.net' } })
    expect(changes()[0].body).toMatchObject({ value: 'y.example.net', oldType: 'CNAME', oldName: 'www', oldValue: 'x.example.net' })
  })

  it('asks which, when several are alike, and names what it cannot find', async () => {
    expect((await call('blink_domains_dns_change', { domain: 'example.com', action: 'update', type: 'MX', name: '@', value: 'c.mail.com' }).catch((e) => e)).hint).toContain('a.mail.com | b.mail.com')
    expect((await change({ action: 'delete', type: 'A', name: 'api', confirm: true }).catch((e) => e)).code).toBe('RECORD_NOT_FOUND')
    expect(changes()).toEqual([])
  })

  it('deletes one only after a yes', async () => {
    expect((await change({ action: 'delete', type: 'CNAME', name: 'www' }).catch((e) => e)).code).toBe('CONFIRMATION_NEEDED')
    expect(changes()).toEqual([])
    await change({ action: 'delete', type: 'MX', name: '@', oldValue: 'b.mail.com', confirm: true })
    expect(changes()).toEqual([{ method: 'DELETE', path: `${DNS}?type=MX&name=&value=b.mail.com&priority=5` }])
  })
})

it('a domain that is not here, or not registered yet, is said so before anything is sent', async () => {
  expect((await refused('blink_domains_transfer_out', { domain: 'fresh.com' })).code).toBe('DOMAIN_NOT_REGISTERED')
  expect((await refused('blink_domains_dns_list', { domain: 'else.com' })).message).toContain('it has example.com')
  expect(changes()).toEqual([])
})
