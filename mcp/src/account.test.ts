/** Signing in and moving between workspaces, against a fake Blink. Each call runs in its own process, with a home folder of its own. */
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

const seen: { method: string; path: string; key: string; body: string }[] = []
let user: 'waiting' | 'allowed' | 'refused' = 'waiting'
let keys: Record<string, string> = {}
let replies: Record<string, () => Response> = {}
const blink = Bun.serve({
  port: 0,
  async fetch(req) {
    const { pathname } = new URL(req.url)
    const at = `${req.method} ${pathname}`
    const key = req.headers.get('authorization')?.replace('Bearer ', '') ?? ''
    seen.push({ method: req.method, path: pathname, key, body: await req.text() })
    if (replies[at]) return replies[at]()
    if (at === 'POST /api/oauth/device') return Response.json({ device_code: 'bdc_1', user_code: 'BCDF-GHJK', verification_uri_complete: 'https://blink.new/auth/cli?login=L1', expires_in: 600, interval: 0.05 })
    if (at === 'POST /api/oauth/token') return user === 'allowed' ? Response.json({ access_token: 'blnk_ak_b', workspace_id: 'wsp_b', workspace_name: 'Two', email: 'ann@x.dev', permissions: ['buy'] })
      : Response.json({ error: user === 'refused' ? 'access_denied' : 'authorization_pending' }, { status: 400 })
    if (!keys[key]) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    if (at === 'GET /api/v1/me') return Response.json({ person: { id: 'usr_1', email: 'ann@x.dev', name: 'Ann' }, workspace: { id: keys[key], name: `Name of ${keys[key]}`, plan: 'team', role: 'owner' }, key: { id: 'wak_1', name: 'x', permissions: [], expires_at: null } })
    if (at === 'DELETE /api/v1/me/key') return Response.json({ ended: true })
    if (at === 'POST /api/workspaces') return Response.json({ id: 'wsp_new', name: 'New', login: { api_key: 'blnk_ak_new' } }, { status: 201 })
    if (at === 'GET /api/workspaces') return Response.json([{ id: keys[key], name: 'One', tier: 'team' }])
    return Response.json({ ok: true })
  },
})
afterAll(() => { void blink.stop(true) })

let home: string
beforeEach(() => { home = mkdtempSync(path.join(tmpdir(), 'blink-mcp-login-')); seen.length = 0; user = 'waiting'; keys = { blnk_ak_a: 'wsp_a', blnk_ak_b: 'wsp_b' }; replies = {} })
afterEach(() => rmSync(home, { recursive: true, force: true }))
const file = (name: string) => path.join(home, '.config/blink', name)
const config = () => (existsSync(file('config.toml')) ? readFileSync(file('config.toml'), 'utf8') : '')
const save = (text: string) => { mkdirSync(path.dirname(file('x')), { recursive: true }); writeFileSync(file('config.toml'), text) }
const IN_A = '[default]\napi_key = "blnk_ak_a"\nworkspace_id = "wsp_a"\nworkspace_name = "One"\nemail = "ann@x.dev"'
const AND_B = `${IN_A}\n\n[wsp_b]\napi_key = "blnk_ak_b"\nworkspace_id = "wsp_b"\nworkspace_name = "Two"`

/** Calls tools one after the other in one server, as the server answers them. */
async function calls(tools: [string, object][], env: Record<string, string> = {}): Promise<Record<string, any>[]> {
  const code = `import { allTools } from '${path.join(import.meta.dir, 'tools/index.ts')}'; import { failure } from '${path.join(import.meta.dir, 'lib/answer.ts')}'
    const out = []; for (const [name, input] of ${JSON.stringify(tools)}) out.push(await allTools[name].execute(allTools[name].inputSchema.parse(input)).catch((e) => failure(e).structuredContent))
    console.log(JSON.stringify(out))`
  const run = Bun.spawn(['bun', '-e', code], { env: { PATH: process.env.PATH!, HOME: home, BLINK_APP_URL: blink.url.origin, ...env }, stdout: 'pipe' })
  return JSON.parse(await new Response(run.stdout).text())
}

describe('blink_login', () => {
  it('gives the link and the code, goes on with the same login, and never shows the key', async () => {
    const [asked] = await calls([['blink_login', {}]])
    expect(asked).toMatchObject({ signed_in: false, needs_person: { url: 'https://blink.new/auth/cli?login=L1', user_code: 'BCDF-GHJK' }, tell_the_user: expect.stringContaining('BCDF-GHJK') })
    setTimeout(() => { user = 'allowed' }, 300)
    const answers = await calls([['blink_login', { waitSeconds: 20 }], ['blink_whoami', {}]])
    expect(answers[0]).toMatchObject({ signed_in: true, email: 'ann@x.dev', workspace: { id: 'wsp_b' }, permissions: ['buy'] })
    expect(answers[1].workspace.id).toBe('wsp_b')
    expect(JSON.stringify([asked, ...answers])).not.toMatch(/blnk_ak_|bdc_/)
    expect(seen.filter((one) => one.path === '/api/oauth/device').length).toBe(1)
    expect(statSync(file('config.toml')).mode & 0o777).toBe(0o600)
    expect(existsSync(file('login.json'))).toBe(false)
  }, 30_000)

  it('a user who says no ends it, and a key in the server settings starts none', async () => {
    await calls([['blink_login', {}]])
    setTimeout(() => { user = 'refused' }, 300)
    expect((await calls([['blink_login', { waitSeconds: 20 }]]))[0].error.code).toBe('LOGIN_REFUSED')
    seen.length = 0
    expect((await calls([['blink_login', {}]], { BLINK_API_KEY: 'blnk_ak_a' }))[0].error.code).toBe('KEY_IS_SET')
    expect([seen, config()]).toEqual([[], ''])
  }, 30_000)

  it('logout ends the key itself, not one in the server settings', async () => {
    save(AND_B)
    expect((await calls([['blink_logout', {}]], { BLINK_API_KEY: 'blnk_ak_b' }))[0]).toMatchObject({ signed_out: true, key_ended: true, warning: expect.stringContaining('BLINK_API_KEY') })
    expect(seen).toMatchObject([{ method: 'DELETE', path: '/api/v1/me/key', key: 'blnk_ak_a' }])
    expect(config()).not.toContain('blnk_ak_a')
    expect(config()).toContain('blnk_ak_b')
  }, 20_000)
})

describe('workspaces', () => {
  it('switch really switches, for the tools and for the CLI, and forgets the project keys of the workspace before', async () => {
    save(AND_B)
    replies['POST /api/project/shop/api-keys/reveal'] = () => Response.json({ key: 'blnk_wt_1' })
    keys.blnk_wt_1 = 'wsp_a'
    replies['GET /api/projects/shop/data-space'] = () => Response.json({ dataSpaceId: 'shop' })
    const core = { BLINK_APIS_URL: blink.url.origin }
    const [, switched, , who] = await calls([['blink_storage_list', { projectId: 'shop' }], ['blink_workspace_switch', { workspace: 'two' }], ['blink_storage_list', { projectId: 'shop' }], ['blink_whoami', {}]], core)
    expect(switched).toEqual({ switched: true, workspace: { id: 'wsp_b', name: 'Name of wsp_b' } })
    expect(who.workspace.id).toBe('wsp_b')
    expect(seen.filter((one) => one.path.endsWith('/reveal')).map((one) => one.key)).toEqual(['blnk_ak_a', 'blnk_ak_b'])
    expect(config()).toContain('[wsp_a]\napi_key = "blnk_ak_a"')
  }, 30_000)

  it('switch without a login that works starts one for that workspace', async () => {
    save(AND_B)
    delete keys.blnk_ak_b
    expect((await calls([['blink_workspace_switch', { workspace: 'wsp_b' }]]))[0]).toMatchObject({ signed_in: false, needs_person: { user_code: 'BCDF-GHJK' } })
    expect(JSON.parse(seen.find((one) => one.path === '/api/oauth/device')!.body).workspace).toBe('wsp_b')
    expect(config()).toContain('blnk_ak_a')
  }, 20_000)

  it('create saves a login to the new one and never shows it', async () => {
    save(IN_A)
    keys.blnk_ak_new = 'wsp_new'
    const answers = await calls([['blink_workspace_create', { name: 'New' }], ['blink_workspace_list', {}], ['blink_workspace_create', { name: 'New', switch: true }], ['blink_whoami', {}]])
    expect(answers[0]).toMatchObject({ id: 'wsp_new', login: 'saved', next: expect.stringContaining('blink_workspace_switch') })
    expect(answers[1]).toMatchObject({ workspaces: [{ id: 'wsp_a', tier: 'team', plan_name: 'Business' }], other_logins: [{ id: 'wsp_new', name: 'New' }] })
    expect(answers[2].login).toBe('in_use')
    expect(answers[3].workspace).toMatchObject({ id: 'wsp_new', plan: 'team', plan_name: 'Business' })
    expect(JSON.stringify(answers)).not.toContain('blnk_ak_')
  }, 20_000)
})

it('a bare "Unauthorized" is explained: a key on a new network comes back with the page that lets it in', async () => {
  save(IN_A)
  replies['GET /api/workspaces'] = () => Response.json({ error: 'Unauthorized' }, { status: 401 })
  expect((await calls([['blink_workspace_list', {}]]))[0].error.message).toContain('This key works')
  replies['GET /api/v1/me'] = () => Response.json({ error: 'New network', code: 'credential_pending_approval', needs_person: { id: 'np1.a.b', url: 'https://cloud.blink.new/api-keys?network=16509', why: 'Paused' } }, { status: 401 })
  expect((await calls([['blink_workspace_list', {}]]))[0].needs_person.url).toBe('https://cloud.blink.new/api-keys?network=16509')
}, 20_000)
