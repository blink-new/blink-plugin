/** API keys and the account, against a fake Blink. */
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

const seen: { method: string; path: string; body: any }[] = []
let replies: Record<string, () => Response> = {}
const ROW = { key_prefix: 'blnk_ak_aaaa...', created_at: '2026-12-01T00:00:00Z', last_used_at: null, expires_at: null, paused_at: null, permissions: [], pending_networks: [] }
const LINK = 'https://cloud.blink.new/api-keys?workspace=w1&key=wak_ci&allow=buy'
const blink = Bun.serve({
  port: 0,
  async fetch(req) {
    const url = new URL(req.url)
    const at = `${req.method} ${url.pathname}`
    const text = await req.text()
    seen.push({ method: req.method, path: url.pathname + url.search, body: text ? JSON.parse(text) : undefined })
    if (replies[at]) return replies[at]()
    if (at === 'GET /api/workspace/api-keys') return Response.json([{ ...ROW, id: 'wak_ci', name: 'CI', permissions: ['buy', 'admin'], credit_limit: 40, limit_reset: 'weekly', spent: 40, keys_made: 2 }, { ...ROW, id: 'wak_1', name: 'Twin', permissions: ['accounts'], from_before: true }, { ...ROW, id: 'wak_2', name: 'Twin' }])
    if (at === 'GET /api/ai-gateway/management-keys') return Response.json({ data: [{ ...ROW, id: 'wak_mk', name: 'Service' }] })
    if (at === 'POST /api/workspace/api-keys') return Response.json({ id: 'wak_new', key_value: 'blnk_ak_secret', permissions: [], expires_at: null }, { status: 201 })
    if (at === 'POST /api/ai-gateway/management-keys') return Response.json({ id: 'wak_mk2', key: 'blnk_mk_secret' }, { status: 201 })
    if (at === 'GET /api/v1/me') return Response.json({ person: { id: 'usr_1', email: 'ann@x.dev', name: 'Ann', preferences: { theme: 'dark', onboarding: { source: 'x' } } }, workspace: { id: 'w1', name: 'One', plan: 'pro', role: 'owner' }, key: { id: 'wak_ci', permissions: [] } })
    if (at === 'GET /api/oauth/connections') return Response.json({ connections: [{ id: 'wak_app', app: { name: 'Claude', host: 'claude.ai' }, workspace: { id: 'w1', name: 'One' } }] })
    return Response.json({ success: true, ended: 1, permissions: ['admin'], customer_id: 'cus_secret' })
  },
})
afterAll(() => { void blink.stop(true) })

let home: string
beforeEach(() => { home = mkdtempSync(path.join(tmpdir(), 'blink-mcp-keys-')); seen.length = 0; replies = {} })
afterEach(() => rmSync(home, { recursive: true, force: true }))

/** One tool in a server of its own, as the server answers it. */
async function call(name: string, input: object = {}): Promise<Record<string, any>> {
  const code = `import { allTools } from '${path.join(import.meta.dir, 'tools/index.ts')}'; import { failure } from '${path.join(import.meta.dir, 'lib/answer.ts')}'
    const tool = allTools['${name}']; console.log(JSON.stringify(await Promise.resolve().then(() => tool.execute(tool.inputSchema.parse(${JSON.stringify(input)}))).catch((e) => failure(e).structuredContent)))`
  const run = Bun.spawn(['bun', '-e', code], { env: { PATH: process.env.PATH!, HOME: home, BLINK_APP_URL: blink.url.origin, BLINK_API_KEY: 'blnk_ak_test' }, stdout: 'pipe' })
  return JSON.parse(await new Response(run.stdout).text())
}
const changes = () => seen.filter((one) => one.method !== 'GET')
const needsPerson = (code: string) => Response.json({ error: 'A person allows it', code, needs_person: { id: 'np1.a.b', url: LINK, why: 'A person allows it', expires_at: null } }, { status: 403 })

it('a 401 is explained by the key only when it is about the key', async () => {
  replies['GET /api/connect/github/sync'] = () => Response.json({ error: 'GitHub authorization expired' }, { status: 401 })
  expect((await call('blink_github_link', { projectId: 'shop-a1b2c3d4' })).error.message).toBe('GitHub authorization expired')
  replies['GET /api/connect/github/sync'] = () => Response.json({ error: 'Unauthorized' }, { status: 401 })
  expect((await call('blink_github_link', { projectId: 'shop-a1b2c3d4' })).error.message).toContain("doesn't take a key for this request")
}, 20_000)

describe('API keys', () => {
  it('list speaks dollars and says what stops each', async () => {
    const { keys } = await call('blink_api_key_list')
    expect(keys[0]).toMatchObject({ id: 'wak_ci', kind: 'workspace', state: 'limit_reached', limit_usd: 10, limit_per: 'week', spent_usd: 10 })
    expect(keys[3]).toMatchObject({ id: 'wak_mk', kind: 'management' })
    expect(keys.slice(0, 2).map((key: { from_before: boolean }) => key.from_before)).toEqual([false, true])
  }, 20_000)

  it('the log goes page by page, and reads a key that has ended by its id', async () => {
    const entry = { id: 'wke_1', at: '2026-12-30T20:00:00Z', action: 'domain.buy', did: 'Buy a domain', allowed: false, about: ['acme.com'], price_usd: 12.99 }
    for (const id of ['wak_ci', 'wak_gone']) replies[`GET /api/workspace/api-keys/${id}/log`] = () => Response.json({ name: 'CI', key_prefix: 'blnk_ak_aaaa...', entries: [entry], next: 'wke_1' })
    expect(await call('blink_api_key_log', { key: 'ci' })).toEqual({ id: 'wak_ci', name: 'CI', key_prefix: 'blnk_ak_aaaa...', entries: [entry], next_cursor: 'wke_1' })
    expect(seen.at(-1)!.path).toBe('/api/workspace/api-keys/wak_ci/log?limit=20')
    seen.length = 0
    expect((await call('blink_api_key_log', { key: 'wak_gone', limit: 5, cursor: 'wke_2' })).id).toBe('wak_gone')
    expect(seen.map((one) => one.path)).toEqual(['/api/workspace/api-keys/wak_gone/log?limit=5&after=wke_2'])
  }, 20_000)

  it('a new key is in a private file and never in the answer', async () => {
    const made = await call('blink_api_key_create', { name: 'CI', limitUsd: 20, models: ['openai/*'], permissions: ['buy'] })
    expect(JSON.stringify(made)).not.toContain('blnk_ak_secret')
    expect(readFileSync(made.key_file, 'utf8')).toBe('blnk_ak_secret')
    expect(statSync(made.key_file).mode & 0o777).toBe(0o600)
    expect(changes()[0].body).toEqual({ name: 'CI', permissions: ['buy'], credit_limit: 80, limit_reset: 'monthly', allowed_models: ['openai/*'] })
    const service = await call('blink_api_key_create', { name: 'Service', management: true })
    expect(readFileSync(service.key_file, 'utf8')).toBe('blnk_mk_secret')
    expect((await call('blink_api_key_create', { name: 'Service', management: true, limitUsd: 5 })).error.code).toBe('MANAGEMENT_KEY_HAS_NO_LIMITS')
  }, 30_000)

  it('without admin nothing is made, and the user gets one link', async () => {
    replies['POST /api/workspace/api-keys'] = () => needsPerson('KEY_PERMISSION_NEEDED')
    expect(await call('blink_api_key_create', { name: 'CI' })).toMatchObject({ needs_person: { url: LINK }, next: expect.stringContaining('blink_needs_person_status') })
  }, 20_000)

  it('update finds a key by its name, keeps the period of its limit, and refuses a name two keys have', async () => {
    await call('blink_api_key_update', { key: 'ci', limitUsd: 50 })
    await call('blink_api_key_update', { key: 'Service', paused: true })
    expect(changes()).toEqual([{ method: 'PATCH', path: '/api/workspace/api-keys/wak_ci', body: { credit_limit: 200 } }, { method: 'PATCH', path: '/api/ai-gateway/management-keys/wak_mk', body: { paused: true } }])
    expect((await call('blink_api_key_update', { key: 'Twin', paused: true })).error).toMatchObject({ code: 'KEY_NAME_NOT_UNIQUE', hint: expect.stringContaining('wak_1, wak_2') })
  }, 30_000)

  it('delete says what is lost first, and ends the keys it made only when told to', async () => {
    expect((await call('blink_api_key_delete', { key: 'CI' })).error).toMatchObject({ code: 'CONFIRMATION_NEEDED', message: expect.stringContaining('2 it made will go on working') })
    expect(changes()).toEqual([])
    await call('blink_api_key_delete', { key: 'CI', withMade: true, confirm: true })
    expect(changes()[0].path).toBe('/api/workspace/api-keys/wak_ci?with_made=true')
  }, 20_000)

  it('a permission and a network are a person’s to give; taking one away leaves the other', async () => {
    replies = { 'POST /api/workspace/api-keys/wak_1/permissions': () => needsPerson('KEY_PERMISSION_NEEDED'), 'POST /api/workspace/api-keys/wak_1/networks': () => needsPerson('NETWORK_NEEDS_PERSON') }
    expect((await call('blink_api_key_permission', { key: 'wak_1', permission: 'buy', allow: true })).needs_person.url).toBe(LINK)
    expect((await call('blink_api_key_allow_network', { key: 'wak_1', asn: 16509 })).needs_person.url).toBe(LINK)
    expect((await call('blink_api_key_permission', { key: 'wak_1', permission: 'accounts', allow: true })).needs_person.url).toBe(LINK)
    await call('blink_api_key_permission', { key: 'CI', permission: 'buy', allow: false })
    expect(changes().map((one) => one.body)).toEqual([{ allow: 'buy' }, { asn: 16509, action: 'approve' }, { allow: 'accounts' }, { permissions: ['admin'] }])
  }, 30_000)
})

it('what a key made without permissions may do can be ended, and not given', async () => {
  replies = { 'POST /api/workspace/api-keys/wak_1/permissions': () => Response.json({ permissions: ['accounts'], from_before: false }) }
  expect(await call('blink_api_key_permission', { key: 'wak_1', permission: 'from_before', allow: false })).toEqual({ id: 'wak_1', permissions: ['accounts'], from_before: false })
  expect((await call('blink_api_key_permission', { key: 'wak_1', permission: 'from_before', allow: true })).error.code).toBe('FROM_BEFORE_CANT_BE_GIVEN')
  await call('blink_api_key_permission', { key: 'wak_1', permission: 'accounts', allow: false })
  expect(changes().map((one) => one.body)).toEqual([{ from_before: false }, { permissions: [] }])
}, 30_000)

describe('the account', () => {
  it('update sends only what was named, and shows nothing Blink keeps for itself', async () => {
    const after = await call('blink_account_update', { name: 'Ada', bio: '', preferences: { theme: 'light' } })
    expect(changes()).toEqual([{ method: 'PATCH', path: '/api/users/usr_1', body: { name: 'Ada', bio: null } }, { method: 'PUT', path: '/api/users/preferences', body: { userId: 'usr_1', preferences: { theme: 'light' } } }])
    expect(after).toMatchObject({ email: 'ann@x.dev', preferences: { theme: 'dark' } })
    expect(JSON.stringify(after)).not.toMatch(/onboarding|cus_secret/)
    expect((await call('blink_account_update')).error.code).toBe('NOTHING_TO_CHANGE')
  }, 20_000)

  // The old hosts are in links that apps out there still send.
  it.each(['cloud', 'developers', 'developer'])('an app that wants AI at the user’s cost gets its own page back, never a yes: %s.blink.new', async (host) => {
    replies['POST /api/ai-gateway/apps'] = () => needsPerson('APP_NEEDS_PERSON')
    const asked = await call('blink_ai_app_allow', { link: `https://${host}.blink.new/auth?callback_url=https%3A%2F%2Facme.com%2Fcb&code_challenge=abc` })
    expect(asked).toMatchObject({ needs_person: { url: LINK }, next: expect.stringContaining('nothing to call again') })
    expect(changes()[0].body).toEqual({ request: 'callback_url=https%3A%2F%2Facme.com%2Fcb&code_challenge=abc' })
  }, 20_000)

  it('delete only gives the page, and an app is disconnected after a yes', async () => {
    replies['DELETE /api/v1/me'] = () => needsPerson('ACCOUNT_DELETION_NEEDS_PERSON')
    expect((await call('blink_account_delete')).needs_person.url).toBe(LINK)
    expect((await call('blink_connected_app_disconnect', { id: 'wak_app' })).error.message).toContain('Claude can no longer work in One')
    expect(await call('blink_connected_app_disconnect', { id: 'wak_app', confirm: true })).toEqual({ disconnected: true, id: 'wak_app' })
    expect(changes().map((one) => one.path)).toEqual(['/api/v1/me', '/api/oauth/connections/wak_app'])
  }, 30_000)
})
