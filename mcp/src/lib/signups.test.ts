/** Starting and claiming a project without an account, against a fake Blink. */
import { afterAll, beforeEach, expect, it } from 'bun:test'
import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const ID = 'todo-u0ab12cd34'
let claimed = false
const keys: Array<string | null> = []
const server = Bun.serve({
  port: 0,
  async fetch(req) {
    const { pathname } = new URL(req.url)
    if (pathname === '/api/agent/identity') return Response.json({ api_key: 'blnk_tk_1', claim_token: 'clm_1', claim_link: 'https://blink.new/activate/link#clk_1', project: { id: ID, name: 'Todo', publishable_key: 'blnk_pk_1', preview_url: 'https://p', expires_at: '2099-01-01' }, capabilities: [], limits: {} }, { status: 201 })
    if (pathname === '/api/agent/identity/claim') return Response.json({ user_code: 'BCDF-GHJK', claim_link: 'https://blink.new/activate/link#clk_2', expires_in: 900 })
    if (pathname === '/api/oauth/token') return claimed ? Response.json({ access_token: 'blnk_rk_1', claimed_by: 'k…@gmail.com', expires_in: 2_592_000 }) : Response.json({ error: 'authorization_pending' }, { status: 400 })
    keys.push(req.headers.get('authorization'))
    return Response.json({ ok: true })
  },
})
const home = mkdtempSync(join(tmpdir(), 'blink-mcp-'))
/** Each call in its own process, as each agent session has its own server; awaited, so the fake Blink can answer. */
async function script(code: string, extra: Record<string, string> = {}) {
  const run = Bun.spawn(['bun', '-e', `import { projectTools as t } from '${join(import.meta.dir, '../tools/project.ts')}'; const out = await (${code}).catch((e) => ({ thrown: e.message })); console.log(JSON.stringify(out))`],
    { env: { PATH: process.env.PATH!, HOME: home, BLINK_APP_URL: server.url.origin, ...extra }, stdout: 'pipe' })
  return JSON.parse(await new Response(run.stdout).text())
}
beforeEach(() => { keys.length = 0 })
afterAll(() => { server.stop(true); rmSync(home, { recursive: true, force: true }) })

it('starts without a key, works with the project key, and switches to the new one after the claim', async () => {
  expect((await script(`t.blink_project_list.execute({ limit: 100, offset: 0 })`)).thrown).toContain('blink_project_start')
  const started = await script(`t.blink_project_start.execute({ name: 'Todo' })`)
  expect(started).toMatchObject({ projectId: ID, publishableKey: 'blnk_pk_1', claim: { url: 'https://blink.new/activate/link#clk_1', project_ends_at: '2099-01-01' } })
  expect((await script(`t.blink_project_claim.execute({ projectId: '${ID}' })`, { TZ: 'America/Los_Angeles' })).claim.tell_the_user).toMatch(/deletes the project on Dec 31, 2098, 4:00\sPM PST if/)
  expect(JSON.stringify(started)).not.toMatch(/blnk_ak_|clm_/) // the agent's transcript carries no secret
  expect(statSync(join(home, '.config/blink/signups.json')).mode & 0o777).toBe(0o600)
  await script(`t.blink_project_get.execute({ projectId: '${ID}' })`)
  expect(await script(`t.blink_project_claim.execute({ projectId: '${ID}' })`)).toMatchObject({ status: 'unclaimed', claim: { url: 'https://blink.new/activate/link#clk_1' } })
  for (const args of [`{ projectId: '${ID}', newLink: true }`, `{ projectId: '${ID}' }`]) expect(await script(`t.blink_project_claim.execute(${args})`)).toMatchObject({ claim: { url: 'https://blink.new/activate/link#clk_2' } })
  claimed = true
  expect(await script(`t.blink_project_claim.execute({ projectId: '${ID}' })`)).toMatchObject({ status: 'claimed', claimed_by: 'k…@gmail.com', tell_the_user: expect.stringContaining('k…@gmail.com claimed the project') })
  await script(`t.blink_project_get.execute({ projectId: '${ID}' })`)
  await script(`t.blink_project_get.execute({ projectId: '${ID}' })`, { BLINK_API_KEY: 'blnk_ak_named' }) // a key somebody set always wins
  expect(keys).toEqual(['Bearer blnk_tk_1', 'Bearer blnk_rk_1', 'Bearer blnk_ak_named'])
}, 60_000)
