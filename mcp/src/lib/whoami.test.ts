/** Whoever the tools act as, against a fake Blink: a login, a key of one project, or both. Each call runs in its own process, with a home folder of its own. */
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

const MINE = 'shop-u0ab12cd34', OPEN = 'todo-u0ab12cd35'
/** What a key opens. A key that is not here is over. */
let opens: Record<string, string> = {}
const UNKNOWN = { error: 'Send a workspace API key.', code: 'UNAUTHORIZED' }
let refusal: object = UNKNOWN
const asked: string[] = []
const blink = Bun.serve({
  port: 0,
  async fetch(req) {
    const { pathname } = new URL(req.url), key = req.headers.get('authorization')?.replace('Bearer ', '') ?? ''
    asked.push(`${key} ${pathname}`)
    if (pathname === '/api/v1/me' && opens[key] === 'all') return Response.json({ person: { email: 'ann@x.dev' }, workspace: { id: 'wsp_1' }, key: { permissions: [] } })
    // As Blink's older routes do: a key of one project is unknown to them, and they don't say why.
    if (pathname.endsWith('/queue/schedules')) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    const project = /^\/api\/v1\/projects\/([^/]+)$/.exec(pathname)?.[1]
    return project && [project, 'all'].includes(opens[key]) ? Response.json({ id: project }) : Response.json(refusal, { status: 401 })
  },
})
afterAll(() => { void blink.stop(true) })

let home: string
const save = (name: string, text: string) => writeFileSync(path.join(home, '.config/blink', name), text)
const later = '2099-01-01T00:00:00.000Z'
const claimed = (over: object = {}) => ({ project_id: MINE, api_key: 'blnk_rk_mine', claim_token: 'clm_1', claim_link: 'l', expires_at: '2026-12-01T00:00:00.000Z', claimed: true, claimed_by: 'k…@gmail.com', key_ends_at: later, ...over })
const open = { project_id: OPEN, api_key: 'blnk_tk_open', claim_token: 'clm_2', claim_link: 'l', expires_at: later }
const started = (...signups: Array<{ project_id: string }>) => save('signups.json', JSON.stringify(Object.fromEntries(signups.map((one) => [one.project_id, one]))))
const LOGIN = '[default]\napi_key = "blnk_ak_ann"\nworkspace_id = "wsp_1"'
beforeEach(() => {
  home = mkdtempSync(path.join(tmpdir(), 'blink-mcp-who-')); mkdirSync(path.join(home, '.config/blink'), { recursive: true })
  asked.length = 0; refusal = UNKNOWN; opens = { blnk_rk_mine: MINE, blnk_tk_open: OPEN, blnk_ak_ann: 'all' }
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

async function call(tool: string, input: object = {}, env: Record<string, string> = {}): Promise<any> {
  const at = (file: string) => path.join(import.meta.dir, file)
  const code = `import { allTools } from '${at('../tools/index.ts')}'; import { failure } from '${at('answer.ts')}'
    const tool = allTools['${tool}']; console.log(JSON.stringify(await tool.execute(tool.inputSchema.parse(${JSON.stringify(input)})).catch((e) => failure(e).structuredContent)))`
  const run = Bun.spawn(['bun', '-e', code], { env: { PATH: process.env.PATH!, HOME: home, BLINK_APP_URL: blink.url.origin, ...env }, stdout: 'pipe' })
  return JSON.parse(await new Response(run.stdout).text())
}

describe('blink_whoami', () => {
  it('without a login it names the projects that open with their own key, and never the key', async () => {
    started(claimed(), open)
    const who = await call('blink_whoami')
    expect(who).toMatchObject({ signed_in: false, key_kind: 'one project', next: expect.stringContaining('blink_login') })
    expect(who.projects).toEqual([{ project_id: OPEN, claimed: false, works: true, project_ends_at: later }, { project_id: MINE, claimed: true, claimed_by: 'k…@gmail.com', works: true, key_ends_at: later }])
    expect(JSON.stringify(who)).not.toMatch(/blnk_|clm_|No Blink key/)
  })

  it('says when Blink no longer takes such a key', async () => {
    started(claimed()); opens = {}
    expect((await call('blink_whoami')).projects[0]).toEqual({ project_id: MINE, claimed: true, claimed_by: 'k…@gmail.com', works: false, key_ends_at: later })
    refusal = { error: 'This API key is paused.', code: 'key_paused' }
    expect((await call('blink_whoami')).projects[0]).toMatchObject({ works: false, why: 'key_paused' })
  })

  it('with a login it is the person, beside the unclaimed projects, which open with their own key even then', async () => {
    save('config.toml', LOGIN); started(claimed(), open)
    const who = await call('blink_whoami')
    expect(who).toMatchObject({ person: { email: 'ann@x.dev' }, key_source: 'login on this computer' })
    expect(who.projects_with_their_own_key.map((one: { project_id: string }) => one.project_id)).toEqual([OPEN])
  })

  it('knows a key of one project that somebody named for this server', async () => {
    started(claimed())
    expect(await call('blink_whoami', {}, { BLINK_API_KEY: 'blnk_rk_mine' })).toMatchObject({ key_source: expect.stringContaining('BLINK_API_KEY'), projects: [{ project_id: MINE, works: true }] })
    expect((await call('blink_whoami', {}, { BLINK_API_KEY: 'blnk_rk_other' })).note).toContain('.blink/project.json')
    expect(asked.some((one) => one.includes('/api/v1/me'))).toBe(false)
  })

  it('without any key, and with one that is over, it says how to get one', async () => {
    expect((await call('blink_whoami')).error.message).toContain('Nobody is signed in')
    started(claimed({ key_ends_at: '2026-01-01T00:00:00.000Z' }))
    expect((await call('blink_whoami')).error.message).toContain('Nobody is signed in')
  })
})

describe('a key of one project', () => {
  const jobs = () => call('blink_queue_schedules', { projectId: MINE })

  it('refused for one thing, it is said to work for the rest, and never to be revoked', async () => {
    started(claimed())
    const { error } = await jobs()
    expect(error.message).toMatch(/^Unauthorized\. Blink refused only this request \(\/api\/project\/shop-u0ab12cd34\/queue\/schedules\)/)
    expect(error.message).toContain('still active')
    expect(error.message).not.toMatch(/revoked|ended/)
  })

  it('passes on what Blink says of the key, and says that it has ended when Blink knows it no more', async () => {
    started(claimed()); opens = {}
    expect((await jobs()).error.message).toContain('has ended: it was revoked, or it never existed')
    refusal = { error: 'This API key is paused.', code: 'key_paused' }
    expect((await jobs()).error).toMatchObject({ code: 'key_paused', message: 'This API key is paused.' })
    started(open); refusal = UNKNOWN
    expect((await call('blink_queue_schedules', { projectId: OPEN })).error.message).toContain('blink_project_claim')
  })

  it('a tool for the whole workspace names the projects instead of "Nobody is signed in"', async () => {
    started(claimed())
    const { error } = await call('blink_project_list')
    expect(error).toMatchObject({ code: 'LOGIN_NEEDED' })
    expect(error.message).toContain(MINE)
    expect(asked).toEqual([])
  })
})
