import { afterAll, afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import type { z } from 'zod'
import { askRootsWith } from './lib/project-folder'
import { askUntil } from './lib/wait-until'
import { failure } from './lib/answer'
import { ApiError } from './lib/api'
import { allTools } from './tools/index'

const APP = 'shop-a1b2c3d4'
const project = realpathSync(mkdtempSync(path.join(tmpdir(), 'blink-mcp-ship-')))
const realFetch = globalThis.fetch
const saved = { key: process.env.BLINK_API_KEY, dir: process.env.BLINK_PROJECT_DIR }
interface Sent { method: string; path: string; query: Record<string, string>; body?: any }
const sent: Sent[] = []
let replies: Record<string, { status?: number; body: unknown }> = {}
const P = `/api/project/${APP}`

beforeEach(() => {
  sent.length = 0
  replies = {}
  process.env.BLINK_API_KEY = 'blnk_ak_test'
  delete process.env.BLINK_PROJECT_DIR
  askRootsWith(async () => [pathToFileURL(project).href])
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    const { pathname, searchParams, host } = new URL(url)
    const method = init.method ?? 'GET'
    if (!host.includes('blink.new')) return new Response(null, { status: 200 })
    sent.push({ method, path: pathname, query: Object.fromEntries(searchParams), body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body })
    const reply = replies[`${method} ${pathname}`] ?? { status: 404, body: { error: 'Not found', code: 'NOT_FOUND' } }
    if (reply.body instanceof Uint8Array) return new Response(reply.body as BodyInit, { headers: { 'content-disposition': 'attachment; filename="backend-bdp_1.zip"' } })
    return Response.json(reply.body, { status: reply.status ?? 200 })
  }) as typeof fetch
})
afterEach(() => {
  globalThis.fetch = realFetch
  for (const [name, value] of [['BLINK_API_KEY', saved.key], ['BLINK_PROJECT_DIR', saved.dir]] as const) {
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
  }
})
afterAll(() => { askRootsWith(async () => []); rmSync(project, { recursive: true, force: true }) })

async function call(name: keyof typeof allTools, input: Record<string, unknown> = {}): Promise<any> {
  const tool = allTools[name] as { inputSchema: z.ZodType; execute: (input: any) => Promise<unknown> }
  return tool.execute(tool.inputSchema.parse({ projectId: APP, ...input }))
}
const changes = () => sent.filter((s) => s.method !== 'GET')

describe('watching', () => {
  it('reads the logs with every filter, and asks for headers only when told to', async () => {
    replies[`GET /api/v1/projects/${APP}/logs`] = { body: { entries: [] } }
    await call('blink_logs', { errorsOnly: true, search: 'checkout', since: '24h', source: 'jobs', limit: 200 })
    expect(sent[0].query).toEqual({ limit: '200', source: 'jobs', level: 'error', q: 'checkout', since: '24h' })
    await call('blink_logs', { headers: true })
    expect(sent[1].query).toEqual({ limit: '50', include: 'headers' })
  })

  it('never says zero when Blink could not count', async () => {
    replies[`GET ${P}/analytics`] = { body: { status: 'error' } }
    await expect(call('blink_analytics')).rejects.toThrow('That is no zero')
    replies[`GET ${P}/functions/__all__/logs/stats`] = { body: { total: 0, buckets: [] } }
    replies[`GET ${P}/functions`] = { body: { functions: [], total: 0, total_requests: 0, counts_unread: true } }
    await expect(call('blink_backend_requests')).rejects.toThrow('That is no zero')
  })

  it('adds up the requests, by route', async () => {
    replies[`GET ${P}/functions/__all__/logs/stats`] = { body: { total: 9, buckets: [{ ok: 5, warn: 1, error: 1 }, { ok: 2, warn: 0, error: 0 }] } }
    replies[`GET ${P}/functions`] = { body: { functions: [{ method: 'GET', name: '/hi', request_count: 9, error_count: 1, p95_ms: 40, last: 'x' }], total: 3, total_requests: 9 } }
    expect(await call('blink_backend_requests', { days: 7 })).toEqual({
      days: 7, requests: 9, ok: 7, client_errors: 1, server_errors: 1, capped: false, routes: [{ method: 'GET', path: '/hi', requests: 9, server_errors: 1, p95_ms: 40 }], more_routes: 2,
    })
  })
})

describe('backend versions', () => {
  const D = `/api/v1/projects/${APP}/backend/deploys`

  it('shows what would change before it puts an earlier deploy live', async () => {
    for (const method of ['GET', 'POST']) replies[`${method} ${D}/bdp_1`] = { body: { ok: true } }
    await call('blink_backend_redeploy', { deployId: 'bdp_1', planOnly: true })
    await call('blink_backend_redeploy', { deployId: 'bdp_1' })
    expect(sent.map((s) => s.method)).toEqual(['GET', 'POST'])
    await expect(call('blink_backend_redeploy', { deployId: 'dep-1' })).rejects.toThrow('bdp_')
  })

  it('saves the source inside the project only, and never over a file', async () => {
    replies[`GET ${D}/download`] = { body: new Uint8Array([80, 75, 0, 255]) }
    const { file } = await call('blink_backend_download')
    expect(file).toBe(path.join(project, 'backend-bdp_1.zip'))
    expect([...readFileSync(file)]).toEqual([80, 75, 0, 255])
    await expect(call('blink_backend_download')).rejects.toThrow('is there already')
    sent.length = 0
    await expect(call('blink_backend_download', { file: '../out.zip' })).rejects.toMatchObject({ code: 'OUTSIDE_PROJECT' })
    expect(sent).toEqual([])
    expect(existsSync(path.join(project, '../out.zip'))).toBe(false)
  })

  it('turns the backend off only with a yes, and on without', async () => {
    for (const method of ['POST', 'DELETE', 'PATCH']) replies[`${method} ${P}/backend`] = { body: {} }
    await expect(call('blink_backend_set', { enabled: false, cliDeploysOnly: true })).rejects.toThrow('Nothing was changed')
    expect(sent).toEqual([])
    await call('blink_backend_set', { enabled: false, confirm: true })
    await call('blink_backend_set', { enabled: true, cliDeploysOnly: true })
    expect(sent.map((s) => s.method)).toEqual(['DELETE', 'PATCH', 'POST'])
  })

  it('gives the record that proves an address, and says when it answers', async () => {
    const record = { type: 'TXT', name: '_blink-verify', value: 'token' }
    replies[`POST ${P}/backend/domains`] = { status: 409, body: { error: 'Prove it', requires_ownership_verification: true, verification_record: record } }
    expect(await call('blink_backend_domain', { action: 'add', hostname: 'api.example.com' })).toMatchObject({ added: false, dns_record: record })
    const row = { id: 'dom_1', hostname: 'api.example.com', status: 'active', ssl_status: 'pending' }
    replies[`GET ${P}/backend/domains`] = { body: { domains: [row] } }
    replies[`POST ${P}/backend/domains/dom_1`] = { body: { domain: { ...row, ssl_status: 'active' } } }
    expect(await call('blink_backend_domain', { action: 'verify', hostname: 'API.example.com' })).toMatchObject({ serves: true })
    await expect(call('blink_backend_domain', { action: 'remove', hostname: 'api.example.com' })).rejects.toThrow('Nothing was changed')
  })
})

describe('email', () => {
  const E = `${P}/email-domains`
  const acme = { id: 'edom_1', domain: 'acme.com', status: 'pending', dkim_status: 'pending', mail_from_status: 'success', registered_domain: 'acme.com', senders: [{ id: 'snd_1', from_address: 'hi@acme.com', from_name: 'Acme', is_default: true }] }
  const all = (domains: object[], more = {}) => { replies[`GET ${E}`] = { body: { domains, availableInWorkspace: [], next_domain_cost: 10, next_sender_cost: 5, ...more } } }
  beforeEach(() => {
    replies[`GET ${E}/edom_1/dns-records`] = { body: { dnsRecords: { dkim: [{ type: 'CNAME', host: 'k1._domainkey.acme.com', value: 'k1.dkim' }], mail_from: null, dmarc: { type: 'TXT', host: '_dmarc.acme.com', value: 'v=DMARC1' } } } }
  })

  it('says the price first, and sends the price the user agreed to', async () => {
    all([])
    const input = { domain: 'acme.com', fromAddress: 'hi@acme.com' }
    expect(await call('blink_email_domain_add', input)).toMatchObject({ done: false, credits: 10 })
    expect(await call('blink_email_domain_add', { ...input, confirm: true })).toMatchObject({ done: false })
    await expect(call('blink_email_domain_add', { ...input, confirm: true, maxCredits: 9 })).rejects.toThrow('more than the 9')
    expect(changes()).toEqual([])
    replies[`POST ${E}`] = { body: { id: 'edom_1' } }
    const list = replies[`GET ${E}`]
    const send = globalThis.fetch
    globalThis.fetch = (async (url: string, init?: RequestInit) => { const answer = await send(url, init); if (init?.method === 'POST') all([acme]); return answer }) as typeof fetch
    expect(await call('blink_email_domain_add', { ...input, confirm: true, maxCredits: 10 })).toMatchObject({ added: true, records: [{ name: 'k1._domainkey', state: 'waiting' }, { name: '_dmarc', state: 'optional' }] })
    expect(list).toBeDefined()
    expect(changes()).toMatchObject([{ body: { domain: 'acme.com', expectedCost: 10 } }])
  })

  it('adds nothing when the server does not say the price', async () => {
    all([], { next_domain_cost: undefined })
    await expect(call('blink_email_domain_add', { domain: 'acme.com', fromAddress: 'hi@acme.com', confirm: true, maxCredits: 50 })).rejects.toThrow('did not say what this costs')
    expect(changes()).toEqual([])
  })

  it('checks a domain that is there instead of adding it again, with the records that are missing', async () => {
    all([acme])
    replies[`POST ${E}/edom_1/verify`] = { body: { verified: false, status: 'pending' } }
    const answer = await call('blink_email_domain_add', { domain: 'ACME.com', fromAddress: 'hi@acme.com' })
    expect(answer).toMatchObject({ verified: false, records: [{ type: 'CNAME' }, { type: 'TXT' }] })
  })

  it('changes and removes a sender by its address', async () => {
    all([acme])
    for (const method of ['PATCH', 'DELETE']) replies[`${method} ${E}/edom_1/senders/snd_1`] = { body: {} }
    await call('blink_email_sender', { action: 'set', address: 'HI@acme.com', makeDefault: true })
    await expect(call('blink_email_sender', { action: 'remove', address: 'hi@acme.com' })).rejects.toThrow('Nothing was changed')
    await call('blink_email_sender', { action: 'remove', address: 'hi@acme.com', confirm: true })
    expect(changes().map((s) => [s.method, s.body])).toEqual([['PATCH', { isDefault: true }], ['DELETE', undefined]])
    await expect(call('blink_email_sender', { action: 'add', address: 'hi@other.com' })).rejects.toThrow('on no email domain')
  })

  it('leaves out who got an email and what about, unless asked', async () => {
    const one = { id: 'eml_1', sent_at: 'now', recipient: 'ann@example.com', subject: 'Your order', sender: 'hi@acme.com', kind: 'app', status: 'bounced', reason: 'no such address', detail: '550 ann@example.com' }
    replies[`GET ${P}/sent-emails`] = { body: { emails: [one], next: 'eml_0', days: 30 } }
    const plain = await call('blink_email_sent', { problemsOnly: true })
    expect(plain).toEqual({ emails: [{ id: 'eml_1', sent_at: 'now', kind: 'app', status: 'bounced', reason: 'no such address' }], next: 'eml_0', days: 30 })
    expect(sent[0].query).toEqual({ limit: '20', problems: '1' })
    expect((await call('blink_email_sent', { fields: ['recipient'] })).emails).toEqual([{ recipient: 'ann@example.com' }])
  })

  it('sends a test to the person, or from the domain that works', async () => {
    replies[`POST ${P}/sent-emails`] = { body: { sent_to: 'me@example.com' } }
    await call('blink_email_test')
    all([acme])
    await expect(call('blink_email_test', { to: 'me@example.com' })).rejects.toThrow('no verified email domain')
    all([acme, { ...acme, id: 'edom_2', domain: 'ok.com', status: 'active' }])
    replies[`POST ${E}/edom_2/test`] = { body: { sentTo: 'me@example.com' } }
    await call('blink_email_test', { to: 'me@example.com' })
    expect(changes().map((s) => s.path)).toEqual([`${P}/sent-emails`, `${E}/edom_2/test`])
  })

  it('changes the look and keeps the rest; a logo comes from the project only', async () => {
    const look = { enabled: false, brandName: null, logo: null, accentColor: '#111111', footerText: 'Bye' }
    replies[`GET ${P}/email-branding`] = { body: { saved: look, defaults: { brandName: 'Shop' } } }
    replies[`PUT ${P}/email-branding`] = { body: { saved: look } }
    replies[`POST ${P}/email-branding/logo`] = { body: { logo: { url: 'https://x/logo.png' } } }
    writeFileSync(path.join(project, 'logo.png'), 'png')
    await call('blink_email_look', { on: true, footer: 'none', logo: 'logo.png' })
    expect(changes()[0].body).toBeInstanceOf(FormData)
    expect(changes()[1].body).toEqual({ enabled: true, brandName: 'Shop', logo: { url: 'https://x/logo.png' }, accentColor: '#111111', footerText: null })
    sent.length = 0
    await expect(call('blink_email_look', { logo: '/etc/hosts.png' })).rejects.toMatchObject({ code: 'FILE_NOT_FOUND' })
    writeFileSync(path.join(project, '.env.png'), 'secret')
    await expect(call('blink_email_look', { logo: '.env.png' })).rejects.toMatchObject({ code: 'HIDDEN_FILE' })
    expect(changes()).toEqual([])
  })
})

describe('domains and hosting', () => {
  const row = { id: 'dom_1', domain: 'acme.com', status: 'pending', dns_records: [{ type: 'A', name: '@', value: '1.2.3.4' }] }

  it('adds a domain for the price agreed to, and never twice', async () => {
    replies[`GET ${P}/domains`] = { body: { domains: [] } }
    replies[`GET ${P}/domains/cost`] = { body: { credits: 20 } }
    replies[`POST ${P}/domains`] = { body: { domain: row } }
    expect(await call('blink_domains_add', { domain: 'Acme.com' })).toMatchObject({ done: false, credits: 20 })
    expect(changes()).toEqual([])
    await call('blink_domains_add', { domain: 'Acme.com', confirm: true, maxCredits: 20 })
    expect(changes()).toMatchObject([{ path: `${P}/domains`, body: { domain: 'acme.com' } }])
    replies[`GET ${P}/domains`] = { body: { domains: [row] } }
    replies[`POST ${P}/domains/dom_1`] = { body: { hostname_status: 'pending', ssl_status: 'pending' } }
    expect(await call('blink_domains_add', { domain: 'acme.com', confirm: true, maxCredits: 20 })).toMatchObject({ serves: false, dns_records: row.dns_records })
    expect(changes().at(-1)?.path).toBe(`${P}/domains/dom_1`)
  })

  it('checks, turns around and removes a domain by its name', async () => {
    replies[`GET ${P}/domains`] = { body: { domains: [row] } }
    replies[`POST ${P}/domains/dom_1`] = { body: { hostname_status: 'active', ssl_status: 'active' } }
    for (const method of ['PATCH', 'DELETE']) replies[`${method} ${P}/domains/dom_1`] = { body: {} }
    expect(await call('blink_domains_verify', { domainId: 'acme.com' })).toMatchObject({ serves: true })
    await call('blink_domains_set', { domain: 'acme.com', main: true })
    await call('blink_domains_set', { domain: 'dom_1', siteAtWww: false })
    expect(changes().slice(1).map((s) => s.body)).toEqual([{ main: true }, { redirect_to_www: false }])
    await expect(call('blink_domains_set', { domain: 'acme.com', main: true, siteAtWww: true })).rejects.toThrow('one thing')
    await expect(call('blink_domains_remove', { domainId: 'acme.com' })).rejects.toThrow('Nothing was changed')
    expect(await call('blink_domains_remove', { domainId: 'acme.com', confirm: true })).toEqual({ removed: true, id: 'dom_1', domain: 'acme.com' })
  })

  it('hands the user the one link to the DNS provider, or the records', async () => {
    replies[`GET ${P}/domains`] = { body: { domains: [row] } }
    const url = `https://developers.blink.new/project/${APP}/domains?dns=dom_1`
    replies[`POST ${P}/domains/dom_1/dns-setup`] = { status: 409, body: { error: 'Signing in at GoDaddy', code: 'DNS_SIGN_IN_NEEDED', needs_person: { id: 'np1.x', url, why: 'Signing in at GoDaddy' } } }
    const refused = await call('blink_domains_set_dns', { domain: 'acme.com' }).catch((error: unknown) => error)
    expect(failure(refused).isError).toBeUndefined()
    expect(failure(refused).structuredContent).toMatchObject({ needs_person: { url }, tell_the_user: expect.stringContaining(url) })
    replies[`POST ${P}/domains/dom_1/dns-setup`] = { body: { done: false, domain: 'acme.com', how: 'by_hand', provider: 'Tiny DNS' } }
    expect(await call('blink_domains_set_dns', { domain: 'acme.com' })).toMatchObject({ provider: 'Tiny DNS', dns_records: row.dns_records })
    replies[`GET ${P}/email-domains`] = { body: { domains: [{ id: 'edom_1', domain: 'acme.com', status: 'pending', dkim_status: 'pending', mail_from_status: 'pending' }], availableInWorkspace: [] } }
    replies[`POST ${P}/email-domains/edom_1/dns-setup`] = { body: { done: true, domain: 'acme.com' } }
    expect((await call('blink_domains_set_dns', { domain: 'acme.com', forEmail: true })).next).toContain('blink_email_domain_verify')
  })

  it('passes on the record that keeps some visitors away from a domain that opens', async () => {
    const issue = { action: 'remove', type: 'A', name: '@', value: '216.69.141.59', provider: 'GoDaddy', message: 'Delete this record at GoDaddy' }
    replies[`GET ${P}/domains`] = { body: { domains: [{ ...row, dns_issues: [issue] }] } }
    replies[`POST ${P}/domains/dom_1`] = { body: { hostname_status: 'active', ssl_status: 'active', dns_issues: [issue] } }
    expect(await call('blink_domains_verify', { domainId: 'acme.com' })).toMatchObject({ serves: true, dns_issues: [issue] })
    expect(await call('blink_domains_list')).toMatchObject({ domains: [{ dns_issues: [issue] }] })
  })

  it('changes the hosting plan for the price it said', async () => {
    replies[`GET ${P}/hosting/change-tier`] = { body: { status: 'active', tier: '50k', plans: [{ tier: '50k', credits_now: 0 }, { tier: '200k', credits_now: 95 }] } }
    replies[`POST ${P}/hosting/change-tier`] = { body: { success: true } }
    expect(await call('blink_hosting_plan')).toMatchObject({ tier: '50k' })
    expect(await call('blink_hosting_plan', { plan: '200k' })).toMatchObject({ done: false, credits: 95 })
    expect(await call('blink_hosting_plan', { plan: '50k' })).toMatchObject({ unchanged: true })
    expect(changes()).toEqual([])
    await call('blink_hosting_plan', { plan: '200k', confirm: true, maxCredits: 95 })
    expect(changes()[0].body).toEqual({ tier: '200k', expectedCredits: 95 })
  })

  it('counts traffic, switches analytics and indexing, and takes a site down only with a yes', async () => {
    replies[`GET ${P}/hosting/status`] = { body: { hosting_tier: '50k', monthly_visits: 50000 } }
    replies[`GET ${P}/hosting/traffic`] = { body: { visits: 12, month: '2026-12' } }
    expect(await call('blink_hosting_traffic')).toEqual({ month: '2026-12', visits: 12, included: 50000, plan: '50k' })
    replies[`GET ${P}/hosting/traffic`] = { body: { visits: 0, month: '2026-12', visitsStatus: 'error' } }
    await expect(call('blink_hosting_traffic')).rejects.toThrow('That is no zero')
    for (const what of ['hosting-analytics', 'indexing']) replies[`PATCH ${P}/${what}`] = { body: {} }
    expect(await call('blink_hosting_set', { indexing: false })).toEqual({ saved: true, indexing: false })
    await expect(call('blink_hosting_deactivate')).rejects.toThrow('Nothing was changed')
    expect(changes()).toMatchObject([{ path: `${P}/indexing`, body: { enabled: false } }])
  })
})

describe('jobs', () => {
  const Q = `${P}/queue`

  it('deletes one dead task, or only those that were counted', async () => {
    replies[`DELETE ${Q}/dlq/tsk_1`] = { body: {} }
    replies[`GET ${Q}/stats`] = { body: { dead: 3, last_dead_at: '2026-12-30 09:00:00' } }
    replies[`DELETE ${Q}/dlq`] = { body: { count: 3 } }
    await expect(call('blink_queue_dlq_delete', { taskId: 'tsk_1' })).rejects.toThrow('Nothing was changed')
    await expect(call('blink_queue_dlq_delete', { all: true })).rejects.toThrow('3 dead tasks')
    await expect(call('blink_queue_dlq_delete', { all: true, confirm: true })).rejects.toThrow('failedUntil')
    await expect(call('blink_queue_dlq_delete')).rejects.toThrow('all: true')
    expect(changes()).toEqual([])
    expect(await call('blink_queue_dlq_delete', { taskId: 'tsk_1', confirm: true })).toEqual({ deleted: 1, taskId: 'tsk_1' })
    expect(await call('blink_queue_dlq_delete', { all: true, confirm: true, failedUntil: '2026-12-30 09:00:00' })).toEqual({ deleted: 3 })
    expect(changes()[1].query).toEqual({ through: '2026-12-30 09:00:00' })
  })

  it('runs a task or a schedule again with its own payload', async () => {
    replies[`GET ${Q}/tasks/tsk_1`] = { body: { task: { task_name: 'resize', status: 'dead', queue: 'media', payload: '{"id":1}', max_retries: 5 } } }
    replies[`GET ${Q}/schedules`] = { body: { schedules: [{ name: 'daily', task_name: 'report', payload: '{"a":2}' }] } }
    replies[`POST ${Q}/enqueue`] = { body: { taskId: 'tsk_2' } }
    await call('blink_queue_rerun', { taskId: 'tsk_1' })
    await call('blink_queue_schedule_run', { name: 'daily' })
    expect(changes().map((s) => s.body)).toEqual([{ taskName: 'resize', payload: { id: 1 }, options: { retries: 5, queue: 'media' } }, { taskName: 'report', payload: { a: 2 }, options: { retries: 0 } }])
    await expect(call('blink_queue_schedule_run', { name: 'nope' })).rejects.toThrow('no schedule "nope"')
  })

  it('reads the tasks page by page, with the runs of one schedule', async () => {
    replies[`GET ${Q}/tasks`] = { body: { tasks: [] } }
    replies[`GET ${Q}/dlq`] = { body: { messages: [] } }
    await call('blink_queue_list', { task: 'daily', scheduled: true, limit: 100, offset: 100 })
    await call('blink_queue_dlq', { offset: 100 })
    expect(sent.map((s) => s.query)).toEqual([{ task: 'daily', scheduled: '1', limit: '100', offset: '100' }, { limit: '100', offset: '100' }])
  })
})

it('reads who is in a realtime channel, and the messages after the last one seen', async () => {
  replies[`GET /api/projects/${APP}/data-space`] = { body: { dataSpaceId: APP } }
  replies[`POST ${P}/api-keys/reveal`] = { body: { key: 'blnk_sk_x' } }
  replies[`GET /api/realtime/${APP}/presence`] = { body: { users: [], count: 0 } }
  replies[`GET /api/realtime/${APP}/messages`] = { body: { messages: [] } }
  await call('blink_realtime_presence', { channel: 'room 1' })
  await call('blink_realtime_messages', { channel: 'room', after: '1767085200000-9' })
  expect(sent.filter((s) => s.path.startsWith('/api/realtime')).map((s) => s.query)).toEqual([{ channel: 'room 1' }, { channel: 'room', limit: '50', start: '1767085200000-10' }])
})

describe('waiting', () => {
  it('asks again while the server is busy, and stops at an answer or a refusal', async () => {
    const answers = [new ApiError(503, 'busy'), { ok: false }, { ok: true }]
    const ask = async () => { const next = answers.shift(); if (next instanceof Error) throw next; return next as { ok: boolean } }
    expect(await askUntil(ask, (a) => a.ok, 5, 1)).toEqual({ ok: true })
    await expect(askUntil(async () => { throw new ApiError(403, 'no') }, () => true, 5, 1)).rejects.toThrow('no')
    expect(await askUntil(async () => ({ ok: false }), (a) => a.ok)).toEqual({ ok: false })
  })
})
