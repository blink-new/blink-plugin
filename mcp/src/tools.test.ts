import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import { failure } from './lib/answer'
import { allTools } from './tools/index'

type Sent = { method: string; path: string; body?: any; auth: string | null }
const APP = 'shop-a1b2c3d4'
const sent: Sent[] = []
let replies: Record<string, { status?: number; body: unknown }> = {}
const realFetch = globalThis.fetch
const realKey = process.env.BLINK_API_KEY
const realDir = process.env.BLINK_PROJECT_DIR

beforeEach(() => {
  sent.length = 0
  replies = {}
  process.env.BLINK_API_KEY = 'blnk_ak_test'
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    const { pathname, search } = new URL(url)
    const method = init.method ?? 'GET'
    sent.push({ method, path: pathname + search, body: init.body && JSON.parse(String(init.body)), auth: new Headers(init.headers).get('authorization') })
    const reply = replies[`${method} ${pathname}`] ?? { body: { ok: true } }
    return Response.json(reply.body, { status: reply.status ?? 200 })
  }) as typeof fetch
})
afterEach(() => {
  globalThis.fetch = realFetch
  if (realKey === undefined) delete process.env.BLINK_API_KEY
  else process.env.BLINK_API_KEY = realKey
  if (realDir === undefined) delete process.env.BLINK_PROJECT_DIR
  else process.env.BLINK_PROJECT_DIR = realDir
})

/** As the server runs a tool: the input goes through its schema first. */
async function call(name: keyof typeof allTools, input: Record<string, unknown> = {}): Promise<any> {
  const tool = allTools[name] as { inputSchema: z.ZodType; execute: (input: any) => Promise<unknown> }
  return tool.execute(tool.inputSchema.parse(input))
}
const changes = () => sent.filter((s) => s.method !== 'GET')

describe('projects', () => {
  it('create keeps the name as typed, on the route that runs no AI and costs nothing', async () => {
    replies['POST /api/v1/projects'] = { body: { project: { id: 'acme-web-k3m9x2p7', name: 'Acme Web' } } }
    expect(await call('blink_project_create', { name: 'Acme Web' })).toEqual({ id: 'acme-web-k3m9x2p7', name: 'Acme Web' })
    expect(sent).toMatchObject([{ method: 'POST', path: '/api/v1/projects', body: { name: 'Acme Web' } }])
  })

  it('list says how many there are, and how to read on past the first hundred', async () => {
    replies['GET /api/v1/projects'] = { body: { projects: [{ id: 'a' }], count: 1, total: 734, offset: 0, limit: 100, has_more: true } }
    expect(await call('blink_project_list')).toEqual({ projects: [{ id: 'a' }], count: 734, next: expect.stringContaining('offset: 100') })
    replies['GET /api/v1/projects'] = { body: { projects: [{ id: 'z' }], count: 1, total: 734, offset: 700, limit: 100, has_more: false } }
    expect(await call('blink_project_list', { offset: 700 })).toEqual({ projects: [{ id: 'z' }], count: 734 })
    expect(sent.map((s) => s.path)).toEqual(['/api/v1/projects?limit=100&offset=0', '/api/v1/projects?limit=100&offset=700'])
  })

  it('the shared link is read at once and closed only after a yes', async () => {
    const path = `/api/project/${APP}/shared-link`
    replies[`GET ${path}`] = { body: { shared_link: { url: 'https://p', until: '2027-01-02T00:00:00Z' } } }
    expect(await call('blink_project_shared_link', { projectId: APP })).toMatchObject({ shared_link: { url: 'https://p' } })
    await expect(call('blink_project_shared_link', { projectId: APP, close: true })).rejects.toMatchObject({ code: 'CONFIRMATION_NEEDED' })
    expect(changes()).toEqual([])
    replies[`DELETE ${path}`] = { body: { shared_link: null } }
    expect(await call('blink_project_shared_link', { projectId: APP, close: true, confirm: true })).toEqual({ projectId: APP, shared_link: null, closed: true })
  })

  it('create passes on what the project is to be, in the words of the route', async () => {
    await call('blink_project_create', { name: 'Acme', mobile: true, region: 'eu', visibility: 'private', description: 'Orders' })
    expect(sent[0].body).toEqual({ name: 'Acme', tech_stack: 'expo-react-native', region: 'eu', visibility: 'private', description: 'Orders' })
  })

  it('create never falls back to the old route, which charges a credit and renames', async () => {
    replies['POST /api/v1/projects'] = { status: 405, body: '' }
    await expect(call('blink_project_create', { name: 'Acme Web' })).rejects.toThrow('Nothing was created')
    expect(sent).toHaveLength(1)
  })
})

it('a route this server does not have is told from a thing it did not find', async () => {
  const mocked = globalThis.fetch
  for (const [status, body, said] of [[404, '<!DOCTYPE html>', "HTTP 404: Blink's server doesn't offer this yet"], [405, '', 'HTTP 405'], [404, '{"error":"Route not found"}', "doesn't offer this yet"], [404, '{"error":"Project not found"}', 'Project not found']] as const) {
    globalThis.fetch = (async () => new Response(body, { status })) as unknown as typeof fetch
    await expect(call('blink_env_list', { projectId: APP })).rejects.toThrow(said)
  }
  globalThis.fetch = mocked
})

it('a bot check of the network is told from a refusal of the key', async () => {
  const mocked = globalThis.fetch
  globalThis.fetch = (async () => new Response('<html>', { status: 403, headers: { 'cf-mitigated': 'challenge' } })) as unknown as typeof fetch
  await expect(call('blink_env_list', { projectId: APP })).rejects.toMatchObject({ code: 'NETWORK_CHECKED', message: expect.stringContaining('the key is fine') })
  globalThis.fetch = mocked
})

it('what deletes, ends or takes away asks first, a new tool too', async () => {
  // The first four can be put back by the tool that undoes them. The last one deletes nothing: it gives the page where the user confirms.
  const harmless = ['blink_queue_cancel', 'blink_ai_batch_cancel', 'blink_ai_preset_restore', 'blink_data_space_disconnect', 'blink_account_delete']
  const names = Object.keys(allTools).filter((name) => /_(delete|remove|release|deactivate|restore|disconnect|purge|cancel|leave|revoke)(_|$)/.test(name))
  // `confirmName`: its exact name has to be given, which says more than a yes.
  const asks = (name: string) => ['confirm', 'confirmName'].some((field) => field in (allTools as unknown as Record<string, { inputSchema: { shape: object } }>)[name]!.inputSchema.shape)
  const silent = names.filter((name) => !asks(name))
  expect(silent.filter((name) => !harmless.includes(name))).toEqual([])
  await expect(call('blink_project_delete', { projectId: APP })).rejects.toMatchObject({ code: 'CONFIRMATION_NEEDED' })
  expect(sent).toEqual([])
})

it('usage comes by period, or split, each from its own route', async () => {
  replies['GET /api/usage/history'] = { body: { data: [{ credits: 1 }, { credits: 2 }] } }
  await call('blink_usage')
  await call('blink_usage', { by: 'project', since: '2026-12-01' })
  expect(await call('blink_usage', { by: 'call', since: '2026-12-01', limit: 2, offset: 4 })).toMatchObject({ next: expect.stringContaining('offset 6') })
  const start = 'start_date=2026-12-01T00%3A00%3A00.000Z'
  expect(sent.map((s) => s.path)).toEqual(['/api/usage/summary?period=month', `/api/usage/by-project?${start}`, `/api/usage/history?${start}&limit=2&offset=4`])
})

it('a database that is there already is no error', async () => {
  expect(await call('blink_db_create', { projectId: APP })).toMatchObject({ created: true })
  replies[`POST /api/v1/projects/${APP}/databases`] = { status: 409, body: { error: 'Database already exists', code: 'DATABASE_EXISTS' } }
  expect(await call('blink_db_create', { projectId: APP, region: 'eu' })).toMatchObject({ created: false })
})

it('feedback goes to the Blink team in the words of the route', async () => {
  await call('blink_submit_feedback', { message: 'The hint names a command that is gone', requestId: 'req_1', projectId: APP })
  expect(changes()).toMatchObject([{ method: 'POST', path: '/api/v1/feedback', body: { message: 'The hint names a command that is gone', request_id: 'req_1', project_id: APP } }])
})

describe('data spaces', () => {
  const SPACE = 'shop-data-k3m9x2p7'
  const list = [{ id: SPACE, name: 'Shop data', region: 'us', apps: [] }]
  beforeEach(() => { replies['GET /api/workspaces'] = { body: [{ id: 'wsp_1', name: 'Harbor' }] } })

  it('list and create use the workspace of the key, or the one that is named', async () => {
    replies['GET /api/workspaces/wsp_1/data-spaces'] = { body: { dataSpaces: list } }
    expect(await call('blink_data_space_list')).toEqual({ dataSpaces: list })
    replies['POST /api/workspaces/wsp_2/data-spaces'] = { status: 201, body: { dataSpace: { id: SPACE, name: 'Shop data', region: 'eu' } } }
    expect(await call('blink_data_space_create', { name: 'Shop data', region: 'eu', workspaceId: 'wsp_2' })).toEqual({ id: SPACE, name: 'Shop data', region: 'eu' })
    expect(sent.map((s) => s.path)).toEqual(['/api/workspaces', '/api/workspaces/wsp_1/data-spaces', '/api/workspaces/wsp_2/data-spaces'])
    expect(changes()[0].body).toEqual({ name: 'Shop data', region: 'eu' })
  })

  it('asks which workspace when there are several, and makes nothing', async () => {
    replies['GET /api/workspaces'] = { body: [{ id: 'wsp_1', name: 'Harbor' }, { id: 'wsp_2', name: 'Pier' }] }
    await expect(call('blink_data_space_create', { name: 'Shop data' })).rejects.toThrow('Harbor (wsp_1), Pier (wsp_2)')
    expect(changes()).toEqual([])
  })

  it('a project can start in one', async () => {
    await call('blink_project_create', { name: 'Shop iOS', dataSpaceId: SPACE })
    expect(changes()).toMatchObject([{ path: '/api/v1/projects', body: { name: 'Shop iOS', data_space_from: SPACE } }])
  })

  it('connect and disconnect say which id the code needs, and the next call goes to the new data', async () => {
    const app = 'app-just-moved'
    const key = (id: string) => { replies[`POST /api/project/${id}/api-keys/reveal`] = { body: { key: `blnk_sk_${id}` } } }
    key(app); key(SPACE)
    replies[`GET /api/projects/${app}/data-space`] = { body: { dataSpaceId: app, linked: false } }
    await call('blink_storage_list', { projectId: app })
    replies[`POST /api/projects/${app}/data-space`] = { body: { ok: true, linked: true, dataSpace: { id: SPACE, name: 'Shop data', apps: [] } } }
    replies[`GET /api/projects/${app}/data-space`] = { body: { dataSpaceId: SPACE, linked: true } }
    const reply = await call('blink_data_space_connect', { projectId: app, dataSpaceId: SPACE })
    expect(reply).toMatchObject({ linked: true, next: expect.stringContaining(`'${SPACE}'`) })
    sent.length = 0
    await call('blink_storage_list', { projectId: app })
    expect(sent.at(-1)!.path).toContain(SPACE)
    replies[`POST /api/projects/${app}/data-space`] = { body: { ok: true, linked: false, dataSpace: { id: app, name: 'App', apps: [] } } }
    await call('blink_data_space_disconnect', { projectId: app })
    expect(changes().filter((s) => s.path.endsWith('/data-space')).map((s) => s.body)).toEqual([{ action: 'disconnect' }])
  })

  it('rename changes the name only', async () => {
    expect(await call('blink_data_space_rename', { dataSpaceId: SPACE, name: 'Store data' })).toEqual({ id: SPACE, name: 'Store data' })
    expect(sent).toMatchObject([{ method: 'PATCH', path: `/api/data-spaces/${SPACE}`, body: { name: 'Store data' } }])
  })

  it('delete needs its exact name, and passes on why Blink refuses', async () => {
    replies[`GET /api/projects/${SPACE}/data-space`] = { body: { dataSpace: { id: SPACE, name: 'Shop data' }, linked: false } }
    await expect(call('blink_data_space_delete', { dataSpaceId: SPACE, confirmName: 'Shop' })).rejects.toThrow('Nothing was deleted: shop-data-k3m9x2p7 is called "Shop data"')
    expect(changes()).toEqual([])
    replies[`DELETE /api/data-spaces/${SPACE}`] = { status: 409, body: { error: 'Shop iOS still uses it.', code: 'DATA_SPACE_IN_USE' } }
    await expect(call('blink_data_space_delete', { dataSpaceId: SPACE, confirmName: 'Shop data' })).rejects.toThrow('Shop iOS still uses it.')
    delete replies[`DELETE /api/data-spaces/${SPACE}`]
    expect(await call('blink_data_space_delete', { dataSpaceId: SPACE, confirmName: 'Shop data' })).toEqual({ id: SPACE, deleted: true })
  })
})

describe('domains', () => {
  const mine = {
    domains: [{ id: 'pdom_1', domain: 'example.com', status: 'active' }, { id: 'pdom_2', domain: 'busy.com', status: 'active', connected_to_other_project: true }],
    orders: [{ id: 'dord_1', domain: 'fresh.com', status: 'authorized' }, { id: 'dord_2', domain: 'unpaid.com', status: 'pending' }],
  }

  it('connect takes a name, a subdomain or an id, and sends the id', async () => {
    replies['GET /api/domains/my'] = { body: mine }
    for (const domain of ['Example.com', 'app.example.com', 'dord_1']) await call('blink_domains_connect', { projectId: APP, domain })
    expect(sent[0].path).toBe(`/api/domains/my?checkConnectedToProjectId=${APP}`)
    expect(changes().map((s) => s.body)).toEqual([
      { domainId: 'pdom_1', projectId: APP },
      { domainId: 'pdom_1', projectId: APP, subdomain: 'app' },
      { domainId: 'dord_1', projectId: APP },
    ])
  })

  it('connect refuses a domain it does not have, an unpaid order, and one another project uses', async () => {
    replies['GET /api/domains/my'] = { body: mine }
    await expect(call('blink_domains_connect', { projectId: APP, domain: 'nope.com' })).rejects.toThrow('blink_domains_add')
    await expect(call('blink_domains_connect', { projectId: APP, domain: 'unpaid.com' })).rejects.toThrow('not paid for')
    await expect(call('blink_domains_connect', { projectId: APP, domain: 'busy.com' })).rejects.toThrow('moveFromOtherProject')
    expect(changes()).toEqual([])
    await call('blink_domains_connect', { projectId: APP, domain: 'busy.com', moveFromOtherProject: true })
    expect(changes()).toHaveLength(1)
  })

  it('add gives the DNS record that proves the domain is yours, which a plain error leaves out', async () => {
    const record = { type: 'TXT', name: '_blink-verify', value: 'token' }
    replies[`GET /api/project/${APP}/domains`] = { body: { domains: [] } }
    replies[`GET /api/project/${APP}/domains/cost`] = { body: { domain: 'acme.com', credits: 0 } }
    replies[`POST /api/project/${APP}/domains`] = { status: 409, body: { error: 'Verify domain ownership before adding it', requires_ownership_verification: true, verification_record: record } }
    expect(await call('blink_domains_add', { projectId: APP, domain: 'acme.com' })).toMatchObject({ added: false, dns_record: record })
    replies[`POST /api/project/${APP}/domains`] = { status: 409, body: { error: 'Domain already exists for this project' } }
    await expect(call('blink_domains_add', { projectId: APP, domain: 'acme.com' })).rejects.toThrow('already exists')
  })
})

describe('queue', () => {
  // blink-apis reads these only from `options` (api/queue/enqueue.ts and schedule.ts).
  it('enqueue sends queue, delay, retries and timeout where the server reads them', async () => {
    await call('blink_queue_enqueue', { projectId: APP, taskName: 'resize', payload: { id: 1 }, queue: 'media', delay: '5m', retries: 0, timeout: '60s' })
    expect(sent[0].body).toEqual({ taskName: 'resize', payload: { id: 1 }, options: { queue: 'media', delay: '5m', retries: 0, timeout: '60s' } })
  })

  it('schedule sends the timezone and retries where the server reads them', async () => {
    await call('blink_queue_schedule', { projectId: APP, name: 'daily', cron: '0 9 * * *', timezone: 'America/New_York', retries: 5 })
    expect(sent[0].body).toEqual({ name: 'daily', cron: '0 9 * * *', payload: {}, options: { timezone: 'America/New_York', retries: 5 } })
  })

  it('refuses a duration the queue would read as no delay', async () => {
    await expect(call('blink_queue_enqueue', { projectId: APP, taskName: 'x', delay: '5 minutes' })).rejects.toThrow('30s, 5m, 1h')
    expect(sent).toEqual([])
  })

  it('reaches a schedule or queue whose name has a question mark', async () => {
    await call('blink_queue_schedule_pause', { projectId: APP, name: 'a?b' })
    await call('blink_queue_schedule_resume', { projectId: APP, name: 'a?b' })
    await call('blink_queue_schedule_delete', { projectId: APP, name: 'a?b', confirm: true })
    await call('blink_queue_delete_queue', { projectId: APP, name: 'a?b', confirm: true })
    const base = `/api/project/${APP}/queue`
    expect(sent.map((s) => s.path)).toEqual([`${base}/schedules/a%3Fb/pause`, `${base}/schedules/a%3Fb/resume`, `${base}/schedules/a%3Fb`, `${base}/queues/a%3Fb`])
  })
})

describe('database', () => {
  const SQL = `/api/v1/projects/${APP}/databases/sql`

  it('reaches staging only when asked, and never guesses another name', async () => {
    await call('blink_db_query', { projectId: APP, sql: 'SELECT 1' })
    await call('blink_db_query', { projectId: APP, sql: 'SELECT 1', env: 'production' })
    await call('blink_db_query', { projectId: APP, sql: 'SELECT 1', env: 'staging' })
    expect(sent.map((s) => s.path)).toEqual([SQL, SQL, `${SQL}?env=staging`])
    await expect(call('blink_db_query', { projectId: APP, sql: 'SELECT 1', env: 'stage' })).rejects.toThrow()
  })

  it('reads the schema, of one table when named, and says which tables there are when it is not one of them', async () => {
    const users = { name: 'users', columns: [{ name: 'id' }], indexes: [], access: 'read: the owner; write: the owner' }, view = { name: 'active', columns: [] }
    replies[`GET /api/v1/projects/${APP}/databases/schema`] = { body: { details: true, schema: { tables: [users, { name: 'orders', columns: [] }], views: [view] } } }
    expect((await call('blink_db_schema', { projectId: APP })).tables.map((t: any) => t.name)).toEqual(['users', 'orders', 'active'])
    expect(await call('blink_db_schema', { projectId: APP, table: 'Users', env: 'staging' })).toEqual({ tables: [users] })
    expect(sent.map((s) => s.path.split('?')[1])).toEqual(['details=1', 'details=1&env=staging'])
    await expect(call('blink_db_schema', { projectId: APP, table: 'user' })).rejects.toMatchObject({ code: 'TABLE_NOT_FOUND', hint: 'Tables: users, orders, active' })
  })

  it('sends SQL over the limit to the CLI, which sends a file in parts', async () => {
    const sql = `INSERT INTO t VALUES ('${'é'.repeat(600_000)}')`
    await expect(call('blink_db_query', { projectId: APP, sql })).rejects.toThrow('blink db exec')
    expect(sent).toEqual([])
  })
})

describe('sign-in methods', () => {
  const AUTH = `/api/projects/${APP}/auth`

  it('sends only what is named, which Blink merges into the settings as they are', async () => {
    await call('blink_auth_set_config', { projectId: APP, provider: 'google', enabled: false })
    await call('blink_auth_set_config', { projectId: APP, mode: 'headless' })
    await call('blink_auth_set_config', { projectId: APP, signUps: false, verifyEmail: true })
    expect(sent.map(({ method, path, body }) => ({ method, path, body }))).toEqual([
      { method: 'PUT', path: AUTH, body: { providers: { google: false } } },
      { method: 'PUT', path: AUTH, body: { mode: 'headless' } },
      { method: 'PUT', path: AUTH, body: { email: { allow_signup: false, require_verification: true } } },
    ])
  })

  it('half a change is refused, and nothing is sent', async () => {
    await expect(call('blink_auth_set_config', { projectId: APP, provider: 'google' })).rejects.toThrow('go together')
    await expect(call('blink_auth_set_config', { projectId: APP })).rejects.toThrow('Nothing was changed')
    expect(sent).toEqual([])
  })

  it('the brand keeps the parts nobody named, an empty text takes one away, and clear takes all', async () => {
    replies[`GET ${AUTH}`] = { body: { auth: { branding: { brandName: 'Acme', replyTo: 'help@acme.com' } } } }
    replies[`PUT ${AUTH}`] = { body: { success: true, auth: {} } }
    await call('blink_auth_brand', { projectId: APP, color: '#0A7CFF', replyTo: '' })
    await call('blink_auth_brand', { projectId: APP, name: '', replyTo: '' })
    await call('blink_auth_brand', { projectId: APP, clear: true })
    expect(changes().map((s) => s.body)).toEqual([{ branding: { brandName: 'Acme', accentColor: '#0A7CFF' } }, { branding: null }, { branding: null }])
    await expect(call('blink_auth_brand', { projectId: APP })).rejects.toThrow('Nothing was changed')
  })

  it('own credentials: a secret from a file, the four parts of Apple, and the address for the provider', async () => {
    process.env.BLINK_PROJECT_DIR = mkdtempSync(join(tmpdir(), 'blink-mcp-'))
    writeFileSync(join(process.env.BLINK_PROJECT_DIR, 'secret'), 'hush\n')
    const answer = await call('blink_auth_credentials_set', { projectId: APP, provider: 'github', clientId: 'gh', secretFile: 'secret' })
    await call('blink_auth_credentials_set', { projectId: APP, provider: 'apple', serviceId: 'com.acme', teamId: 'T', keyId: 'K', secret: 'p8' })
    await expect(call('blink_auth_credentials_remove', { projectId: APP, provider: 'github' })).rejects.toThrow('Nothing was changed')
    await call('blink_auth_credentials_remove', { projectId: APP, provider: 'github', confirm: true })
    expect(changes().map(({ method, path, body }) => ({ method, path, body }))).toEqual([
      { method: 'POST', path: `${AUTH}/byoc`, body: { provider: 'github', client_id: 'gh', client_secret: 'hush' } },
      { method: 'POST', path: `${AUTH}/byoc`, body: { provider: 'apple', service_id: 'com.acme', team_id: 'T', key_id: 'K', private_key: 'p8' } },
      { method: 'DELETE', path: `${AUTH}/byoc`, body: { provider: 'github' } },
    ])
    expect(answer.redirect_url).toBe('https://blink.new/api/auth/github/callback')
    expect(JSON.stringify(answer)).not.toContain('hush')
  })

  it('own credentials: the tenant of a Microsoft app is sent when it is named, also an empty one', async () => {
    const app = { projectId: APP, provider: 'microsoft', clientId: 'ms' }
    for (const tenant of [{ tenantId: 'acme.com' }, { tenantId: '' }, {}]) await call('blink_auth_credentials_set', { ...app, ...tenant })
    const body = { provider: 'microsoft', client_id: 'ms' }
    expect(changes().map((s) => s.body)).toEqual([{ ...body, tenant_id: 'acme.com' }, { ...body, tenant_id: '' }, body])
  })

  it.each(['google', 'github', 'microsoft', 'apple'])('own credentials: %s says that it is off and how to turn it on, and nothing when it is on or unknown', async (provider) => {
    const app = provider === 'apple' ? { serviceId: 's', teamId: 'T', keyId: 'K', secret: 'p8' } : { clientId: 'x', secret: 'y' }
    const save = (setting: unknown, status = 200) => {
      replies[`GET ${AUTH}`] = { status, body: { auth: { providers: { [provider]: setting } } } }
      return call('blink_auth_credentials_set', { projectId: APP, provider, ...app })
    }
    const off = await save({ client_id: 'x', has_secret: true, disabled: true })
    expect(off).toMatchObject({ success: true, enabled: false })
    expect(off.next).toEndWith(`Sign-in with ${provider} is off. Turn it on: blink_auth_set_config with {"projectId":"${APP}","provider":"${provider}","enabled":true}.`)
    for (const answer of [await save({ client_id: 'x', has_secret: true }), await save({ disabled: true }, 503)]) {
      expect(answer).toMatchObject({ success: true, provider })
      expect(answer).not.toHaveProperty('enabled')
      expect(answer.next).not.toContain('is off')
    }
    expect(changes().every((s) => s.method === 'POST')).toBe(true)
  })

  it.each([['/etc/hosts', 'OUTSIDE_PROJECT'], ['.env', 'HIDDEN_FILE'], ['nothing-here', 'FILE_NOT_FOUND']])('own credentials: %s is no file to take a secret from', async (secretFile, code) => {
    process.env.BLINK_PROJECT_DIR = mkdtempSync(join(tmpdir(), 'blink-mcp-'))
    writeFileSync(join(process.env.BLINK_PROJECT_DIR, '.env'), 'KEY=1\n')
    await expect(call('blink_auth_credentials_set', { projectId: APP, provider: 'github', clientId: 'gh', secretFile })).rejects.toMatchObject({ code })
    expect(sent).toEqual([])
  })
})

describe('connected accounts', () => {
  const AT = '/api/projects/space-1/integrations'
  const ADA = { account_id: 'ada@acme.com', account_label: 'ada@acme.com' }
  const gmail = (over: object = {}) => ({ name: 'Gmail', enabled: true, accounts: [ADA], ...over })
  beforeEach(() => { replies['GET /api/projects/app-that-shares/data-space'] = { body: { dataSpaceId: 'space-1', linked: true } } })
  const input = { projectId: 'app-that-shares', service: 'gmail' }

  it('connect names the account, and a link for a person stays an answer with everything in it', async () => {
    replies[`POST ${AT}/connect`] = { body: { provider: 'composio_gmail', connected: true, account: ADA, ...gmail() } }
    expect(await call('blink_connector_connect', { ...input, besides: ['old@acme.com'] })).toMatchObject({ tell_the_user: expect.stringContaining('acts as ada@acme.com') })
    expect(changes()).toMatchObject([{ path: `${AT}/connect`, body: { provider: 'gmail', besides: ['old@acme.com'] } }])
    const ask = { id: 'np1.x', url: 'https://blink.new/api/connect/composio/composio_gmail/authorize', why: 'Sign in at Gmail', expires_at: null }
    replies[`POST ${AT}/connect`] = { status: 409, body: { error: 'Sign in at Gmail', code: 'CONNECTOR_NOT_CONNECTED', needs_person: ask } }
    const refused = await call('blink_connector_connect', input).catch((error) => failure(error))
    expect(refused.isError).toBeUndefined()
    expect(refused.structuredContent).toMatchObject({ needs_person: ask })
  })

  it('switching on says whose accounts it opens, off does not; accounts leaves out what nobody connected', async () => {
    replies[`PATCH ${AT}`] = { body: { provider: 'composio_gmail', connector: gmail({ accounts: [ADA, { account_id: 'b', account_label: 'bob' }] }) } }
    expect((await call('blink_connector_switch', { ...input, on: true })).tell_the_user).toContain('any of ada@acme.com, bob')
    replies[`PATCH ${AT}`] = { body: { provider: 'composio_gmail', connector: gmail({ enabled: false }) } }
    expect(await call('blink_connector_switch', { ...input, on: false })).not.toHaveProperty('tell_the_user')
    expect(changes().map((s) => s.body)).toEqual([{ provider: 'gmail', enabled: true }, { provider: 'gmail', enabled: false }])
    await expect(call('blink_connector_switch', input)).rejects.toThrow('Nothing was changed')
    replies[`GET ${AT}`] = { body: { providers: { composio_gmail: gmail({ enabled: false }), slack: gmail({ enabled: false, accounts: [] }) } } }
    expect(Object.keys((await call('blink_connector_accounts', { projectId: 'app-that-shares' })).connectors)).toEqual(['composio_gmail'])
  })

  it('disconnect ends nothing without confirm', async () => {
    await expect(call('blink_connector_disconnect', { ...input, accountId: 'ada@acme.com' })).rejects.toThrow('Nothing was changed')
    expect(changes()).toEqual([])
    await call('blink_connector_disconnect', { ...input, accountId: 'ada@acme.com', confirm: true })
    expect(changes()).toMatchObject([{ method: 'DELETE', path: AT, body: { provider: 'gmail', account_id: 'ada@acme.com' } }])
  })

  it('calls go by the data space, as the code of the app does', async () => {
    await call('blink_connector_exec', { projectId: 'app-that-shares', provider: 'slack', endpoint: '/users.list' })
    expect(changes()[0]!.body.project_id).toBe('space-1')
  })
})

describe('the GitHub repository of an app builder project', () => {
  const Q = `?projectId=${APP}`
  it('sends what the CLI sends, and shows the link and the branches without a change', async () => {
    await call('blink_github_link', { projectId: APP })
    await call('blink_github_branch', { projectId: APP })
    expect(changes()).toEqual([])
    await call('blink_github_link', { projectId: APP, repository: 'acme/shop', create: true })
    await call('blink_github_branch', { projectId: APP, branch: 'dev', create: true, from: 'main' })
    await call('blink_github_sync', { projectId: APP, direction: 'push', message: 'Ship it' })
    await call('blink_github_auto_push', { projectId: APP, on: false })
    expect(changes().map(({ method, path, body }) => [method, path, body])).toEqual([
      ['POST', `/api/connect/github/project${Q}`, { repository: 'acme/shop', create: true, private: true }],
      ['POST', `/api/connect/github/branches${Q}`, { projectId: APP, branchName: 'dev', action: 'create_and_set_target', fromBranch: 'main' }],
      ['POST', `/api/connect/github/sync${Q}`, { direction: 'push', persistVersion: true, commitMessage: 'Ship it' }],
      ['PATCH', `/api/connect/github/project${Q}`, { auto_sync: false }],
    ])
  })

  it('overwriting and unlinking wait for confirm', async () => {
    await expect(call('blink_github_sync', { projectId: APP, direction: 'pull', force: true })).rejects.toThrow("overwrites the project's files")
    await expect(call('blink_github_unlink', { projectId: APP })).rejects.toThrow('no longer go to GitHub')
    expect(changes()).toEqual([])
    await call('blink_github_sync', { projectId: APP, direction: 'pull', force: true, confirm: true })
    await call('blink_github_unlink', { projectId: APP, confirm: true })
    expect(changes().map(({ method, body }) => [method, body])).toEqual([['POST', { direction: 'pull', persistVersion: true, forceOverwrite: true }], ['DELETE', undefined]])
  })
})

describe('who may read and write', () => {
  const PATH = `/api/project/${APP}/security`
  const MEMBERS = { table: 'team_members', user_field: 'user_id', resource_field: 'team_id', row_field: 'team_id' }
  const stored = (tables: object, version = 'v1') => { replies[`GET ${PATH}`] = { body: { policy: { version: 1, modules: { ai: { require_auth: true }, db: { tables } } }, version, data_space_id: 'space-1' } } }

  it('a module, the daily AI limit and the rule for all tables change nothing else', async () => {
    await call('blink_security_set', { projectId: APP, module: 'db', requireAuth: true })
    for (const dailyAiCredits of [20, 0]) await call('blink_security_set', { projectId: APP, dailyAiCredits })
    await call('blink_security_rls', { projectId: APP, mode: 'owner', ownerField: 'author_id' })
    expect(sent.map(({ method, body }) => ({ method, body }))).toEqual([
      { method: 'PATCH', body: { module: 'db', require_auth: true } },
      { method: 'PATCH', body: { ai_daily_credits_per_user: 20 } },
      { method: 'PATCH', body: { ai_daily_credits_per_user: 0 } },
      { method: 'PATCH', body: { rls_mode: 'owner', owner_field: 'author_id' } },
    ])
  })

  it('a whole policy is looked at first, and saved only as it was shown', async () => {
    const policy = { version: 1, defaults: { require_auth: true }, modules: { db: { tables: { posts: { read: 'public' } } } } }
    const plan = { changes: [{ path: 'modules.db.tables.posts.read', from: null, to: 'public' }, { path: 'modules.ai.daily_credits_per_user', from: 20, to: null, means: 'the usual limit: 1,000 credits per person a day' }], opens: 'the table "posts"', version: 'v1', data_space_id: 'space-1' }
    replies[`POST ${PATH}/plan`] = { body: plan }
    const saves = () => changes().filter(({ method }) => method === 'PUT')

    const shown = await call('blink_security_apply', { projectId: APP, policy }) as { plan: string }
    expect(shown).toMatchObject({ saved: false, changes: plan.changes, people_without_an_account_then_reach: 'the table "posts"', next: expect.stringContaining('Show the user') })
    // The version blink_security_get gives is no plan, so nobody skips the look with it.
    for (const wrong of ['v1', '']) await expect(call('blink_security_apply', { projectId: APP, policy, plan: wrong })).rejects.toThrow('Nothing was changed')
    replies[`POST ${PATH}/plan`] = { body: { ...plan, version: 'v2' } }
    await expect(call('blink_security_apply', { projectId: APP, policy, plan: shown.plan })).rejects.toThrow('Nothing was changed')
    expect(saves()).toEqual([])

    // The same changes in another order are the same plan.
    replies[`POST ${PATH}/plan`] = { body: { ...plan, changes: [...plan.changes].reverse() } }
    replies[`PUT ${PATH}`] = { body: { success: true, version: 'v3' } }
    expect(await call('blink_security_apply', { projectId: APP, policy, plan: shown.plan })).toMatchObject({ saved: true, version: 'v3' })
    expect(saves()).toMatchObject([{ path: `${PATH}?data_space=space-1`, body: { policy, version: 'v1' } }])

    replies[`POST ${PATH}/plan`] = { body: { ...plan, changes: [], opens: null } }
    expect(await call('blink_security_apply', { projectId: APP, policy, plan: shown.plan })).toMatchObject({ saved: false, changes: [] })
    expect(saves()).toHaveLength(1)
  })

  it('a table gets the side that is named', async () => {
    await call('blink_security_table', { projectId: APP, table: 'posts', read: 'public' })
    expect(sent).toMatchObject([{ method: 'PATCH', path: PATH, body: { tables: { posts: { read: 'public' } } } }])
  })

  it('a rule the server refuses is an error with its reason', async () => {
    replies[`PATCH ${PATH}`] = { body: { success: false, rejected: [{ table: 'posts', error: 'posts has no column user_id' }] } }
    await expect(call('blink_security_table', { projectId: APP, table: 'posts', write: 'owner' })).rejects.toThrow('posts has no column user_id')
  })

  it('membership uses the groups the table had, and asks for them when it had none', async () => {
    stored({ Docs: { read: 'deny', membership: MEMBERS } })
    await call('blink_security_table', { projectId: APP, table: 'docs', read: 'membership' })
    expect(changes().map((s) => s.body)).toEqual([{ tables: { docs: { read: 'membership', membership: MEMBERS } } }])
    await expect(call('blink_security_table', { projectId: APP, table: 'notes', read: 'membership' })).rejects.toThrow('no groups yet')
    expect(changes()).toHaveLength(1)
  })

  it('default takes a side away over the version it was read from, and everything else goes back as it came', async () => {
    stored({ Posts: { read: 'public', write: 'owner' }, notes: { read: 'deny' } })
    await call('blink_security_table', { projectId: APP, table: 'posts', read: 'default' })
    expect(changes()).toMatchObject([{ method: 'PUT', path: `${PATH}?data_space=space-1`, body: { version: 'v1' } }])
    expect(changes()[0]!.body.policy).toEqual({ version: 1, modules: { ai: { require_auth: true }, db: { tables: { Posts: { write: 'owner' }, notes: { read: 'deny' } } } } })
  })
})

describe('credits', () => {
  const month = new Date().toISOString().slice(0, 7)

  it('gives the credits left and this month\'s use, never an earlier month as this one', async () => {
    const balance = { credits_left: 157.5, plan: 'Pro', workspace: { id: 'w1', name: 'Acme' } }
    replies['GET /api/usage/summary'] = { body: { data: [{ time_bucket: `${month}-01 00:00:00`, total_credits: 42.25, total_requests: 7 }], balance } }
    expect(await call('blink_credits')).toEqual({ ...balance, your_use: { month, credits: 42.25, requests: 7 } })
    expect(sent[0].path).toBe('/api/usage/summary?period=month&include=balance')
    replies['GET /api/usage/summary'] = { body: { data: [{ time_bucket: '2025-02-01 00:00:00', total_credits: 900, total_requests: 9 }], balance } }
    expect((await call('blink_credits')).your_use).toEqual({ month, credits: 0, requests: 0 })
  })

  it('says where the balance is when the server does not send it', async () => {
    replies['GET /api/usage/summary'] = { body: { data: [] } }
    expect(await call('blink_credits')).toMatchObject({ credits_left: null, see: 'https://cloud.blink.new/usage' })
  })
})

describe('hosting activate and reactivate', () => {
  const list = `GET /api/project/${APP}/deployments`

  it('stop before they replace a site sent with blink deploy --prod', async () => {
    replies[list] = { body: { deployments: [], latest_production: { id: 'dep-1', source: 'cli' } } }
    for (const name of ['blink_hosting_activate', 'blink_hosting_reactivate'] as const) {
      await expect(call(name, { projectId: APP })).rejects.toThrow('replaceDeployedSite')
    }
    expect(changes()).toEqual([])
    await call('blink_hosting_activate', { projectId: APP, replaceDeployedSite: true })
    expect(changes().map((s) => s.path)).toEqual([`/api/project/${APP}/hosting/activate`])
  })

  it('go ahead for a builder site or a first one, and are careful when the server cannot say', async () => {
    replies[list] = { body: { deployments: [], latest_production: { id: 'dep-1', source: 'builder' } } }
    await call('blink_hosting_activate', { projectId: APP })
    replies[list] = { body: { deployments: [], latest_production: null } }
    await call('blink_hosting_reactivate', { projectId: APP })
    expect(changes()).toHaveLength(2)
    replies[list] = { status: 404, body: '<html>' }
    await expect(call('blink_hosting_activate', { projectId: APP })).rejects.toThrow('replaceDeployedSite')
    globalThis.fetch = (async () => { throw new TypeError('fetch failed') }) as unknown as typeof fetch
    await expect(call('blink_hosting_activate', { projectId: APP })).rejects.toThrow('fetch failed')
  })

  it('pass on a refusal that has nothing to do with the site', async () => {
    replies[list] = { status: 404, body: { error: 'Project not found', code: 'PROJECT_NOT_FOUND' } }
    await expect(call('blink_hosting_activate', { projectId: APP })).rejects.toThrow('Project not found')
  })
})

describe('versions', () => {
  it('restore sends no key in the body', async () => {
    await expect(call('blink_versions_restore', { projectId: APP, versionId: 'ver-abc12345' })).rejects.toMatchObject({ code: 'CONFIRMATION_NEEDED' })
    await call('blink_versions_restore', { projectId: APP, versionId: 'ver-abc12345', confirm: true })
    expect(sent[0].body).toEqual({ projectId: APP, identifier: 'ver-abc12345' })
    expect(sent[0].auth).toBe('Bearer blnk_ak_test')
  })
})

describe('phone', () => {
  it('buy finds a number first, because the server takes only an exact one', async () => {
    replies['GET /api/v1/phone-numbers/available'] = { body: { numbers: [{ phone_number: '+14155550100', locality: 'San Francisco', country: 'US' }], monthly_credits: 25 } }
    await call('blink_phone_buy', { label: 'Sales', areaCode: '415' })
    expect(sent[0].path).toBe('/api/v1/phone-numbers/available?country=US&area_code=415')
    expect(changes()[0]).toMatchObject({ path: '/api/v1/phone-numbers', body: { phone_number: '+14155550100', label: 'Sales', locality: 'San Francisco', country: 'US' } })
    replies['GET /api/v1/phone-numbers/available'] = { body: { numbers: [] } }
    await expect(call('blink_phone_buy', { country: 'GB' })).rejects.toThrow('No number is available')
  })
})

describe('plan claims match the server', () => {
  const says = (name: keyof typeof allTools) => allTools[name].description
  // auto-engineer src/lib/tiers/capabilities.ts, blink-apis api/middleware/project-auth.ts and api/v1/phone-numbers.ts.
  it.each([
    ['blink_domains_add', 'Starter'], ['blink_domains_purchase', 'Starter'], ['blink_hosting_activate', 'Starter'], ['blink_hosting_reactivate', 'Starter'],
  ] as const)('%s needs %s', (name, plan) => {
    expect(says(name)).toContain(`Needs the ${plan} plan or higher`)
  })

  it.each(['blink_backend_deploy', 'blink_queue_enqueue', 'blink_queue_schedule'] as const)('%s names every plan from Pro up, Business first: it costs less', (name) => {
    expect(says(name)).toContain('Needs the Business plan (from $40 a month), Pro or Max')
  })

  it('claims no plan where the server asks for none', () => {
    for (const name of ['blink_domains_connect', 'blink_backend_status', 'blink_backend_logs'] as const) expect(says(name)).not.toMatch(/\bplan\b/)
  })
})
