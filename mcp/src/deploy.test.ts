import { afterAll, afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { unzipSync } from 'fflate'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import type { z } from 'zod'
import { askRootsWith } from './lib/project-folder'
import { deployTools } from './tools/deploy'

const APP = 'shop-a1b2c3d4'
const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'blink-mcp-deploy-')))
const project = path.join(root, 'shop')
const start = process.cwd()
const realFetch = globalThis.fetch
const saved = { key: process.env.BLINK_API_KEY, dir: process.env.BLINK_PROJECT_DIR }

interface Sent { method: string; url: string; auth: string | null; body?: any; bytes?: Uint8Array }
const sent: Sent[] = []
let replies: Record<string, { status?: number; body: unknown }> = {}

const put = (file: string, data: string | Uint8Array = 'x') => {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
  writeFileSync(path.join(root, file), data)
}
async function call(name: keyof typeof deployTools, input: Record<string, unknown> = {}): Promise<any> {
  const tool = deployTools[name] as { inputSchema: z.ZodType; execute: (input: any) => Promise<unknown> }
  return tool.execute(tool.inputSchema.parse({ projectId: APP, ...input }))
}
const paths = () => sent[0].body.files.map((f: { path: string }) => f.path).sort()

beforeEach(() => {
  sent.length = 0
  replies = { [`POST /api/project/${APP}/deploy`]: { body: { deployment_id: 'dep-1', url: 'https://shop.blinkpowered.com', status: 'deployed' } } }
  process.env.BLINK_API_KEY = 'blnk_ak_test'
  delete process.env.BLINK_PROJECT_DIR
  rmSync(project, { recursive: true, force: true })
  put('shop/dist/index.html', '<h1>hi</h1>')
  askRootsWith(async () => [pathToFileURL(project).href])
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    const { pathname, host } = new URL(url)
    const method = init.method ?? 'GET'
    const json = typeof init.body === 'string'
    sent.push({ method, url: host === 'blink.new' ? pathname : url, auth: new Headers(init.headers).get('authorization'), body: json ? JSON.parse(init.body as string) : undefined, bytes: json ? undefined : init.body as Uint8Array })
    const reply = replies[`${method} ${pathname}`] ?? { status: 404, body: { error: 'Not found', code: 'NOT_FOUND' } }
    return Response.json(reply.body, { status: reply.status ?? 200 })
  }) as typeof fetch
})
afterEach(() => { globalThis.fetch = realFetch; process.chdir(start) })
afterAll(() => {
  rmSync(root, { recursive: true, force: true })
  for (const [name, value] of [['BLINK_API_KEY', saved.key], ['BLINK_PROJECT_DIR', saved.dir]] as const) {
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
  }
})

describe('blink_deploy', () => {
  it('sends the build folder as a preview, and to the live address only when asked', async () => {
    expect(await call('blink_deploy')).toMatchObject({ deployment_id: 'dep-1', files: 1, folder: path.join(project, 'dist') })
    expect(sent[0]).toMatchObject({ method: 'POST', url: `/api/project/${APP}/deploy`, body: { production: false, files: [{ path: 'index.html', content: Buffer.from('<h1>hi</h1>').toString('base64'), mimeType: 'text/html' }] } })
    await call('blink_deploy', { folder: './dist', production: true, name: 'v2' })
    expect(sent[1].body).toMatchObject({ production: true, name: 'v2' })
  })

  const READY = {
    status: 'ready_to_go_live', code: 'READY_TO_GO_LIVE', name: 'Shop', deployment_id: 'dep-7', url: 'https://shop.blinkusercontent.com', public_address: 'https://shop.blinkpowered.com',
    error: 'Shop is ready to go live at https://shop.blinkpowered.com.', hint: 'x', needs_person: { id: 'np1.live', url: `https://cloud.blink.new/go-live/${APP}`, why: 'Picks a plan.', expires_at: null },
  }

  it('a site that waits for a plan is good news with both links, and is never sent again', async () => {
    replies[`POST /api/project/${APP}/deploy`] = { status: 402, body: READY }
    const answer = await call('blink_deploy', { production: true })
    expect(answer).toMatchObject({ status: 'ready_to_go_live', name: 'Shop', deployment_id: 'dep-7', preview_url: READY.url, public_address: READY.public_address, needs_person: READY.needs_person, files: 1 })
    expect(answer.tell_the_user).toMatch(/^Shop is ready to go live[^\n]*\nGo live: https:\/\/cloud\.blink\.new\/go-live\/.*\n.*https:\/\/shop\.blinkusercontent\.com$/)
    expect(answer.next).toContain('do not send it again')
    expect(answer.next).toContain('Until it is live, every new preview replaces the build that goes live.')
    expect(answer.next).toContain('blink_go_live_status')
    expect(JSON.stringify(answer)).not.toMatch(/call this tool again|blink_needs_person_status/)
  })

  it('shows the user the page once, also when the hint names it for older clients', async () => {
    replies[`POST /api/project/${APP}/deploy`] = { status: 402, body: { ...READY, hint: `Show the user this page: ${READY.needs_person.url}` } }
    const answer = await call('blink_deploy', { production: true })
    expect(answer.tell_the_user.split(READY.needs_person.url)).toHaveLength(2)
    expect(answer).not.toHaveProperty('hint')
  })

  it('shows the page once, also when the news and the reason name it', async () => {
    const news = `Shop is ready to go live at shop.blinkpowered.com. A person picks the plan at ${READY.needs_person.url} and then it is live.`
    replies[`POST /api/project/${APP}/deploy`] = { status: 402, body: { ...READY, error: news, needs_person: { ...READY.needs_person, why: news } } }
    const told = (await call('blink_deploy', { production: true })).tell_the_user
    expect(told.split(READY.needs_person.url)).toHaveLength(2)
    expect(told).toContain(READY.url)
  })

  it('passes on what Blink says of who can open a preview', async () => {
    const note = 'Only you and the people in the project can open this preview. To show it to everyone: https://cloud.blink.new/go-live/shop'
    replies[`POST /api/project/${APP}/deploy`] = { body: { deployment_id: 'dep-1', url: 'https://p', status: 'deployed', note, go_live: 'https://cloud.blink.new/go-live/shop' } }
    expect(await call('blink_deploy')).toMatchObject({ note, go_live: 'https://cloud.blink.new/go-live/shop' })
  })

  it('promote says the same, and that nothing was promoted yet', async () => {
    replies[`GET /api/project/${APP}/deployments`] = { body: { deployments: [{ id: 'dep-p', environment: 'preview', status: 'live', files_kept: true }] } }
    replies[`GET /api/project/${APP}/deployments/dep-p`] = { body: { id: 'dep-p', environment: 'preview', status: 'live', files_kept: true } }
    replies[`POST /api/v1/projects/${APP}/deployments/dep-p/promote`] = { status: 402, body: { ...READY, deployment_id: undefined } }
    expect(await call('blink_promote', { deploymentId: 'dep-p' })).toMatchObject({ promoted: false, status: 'ready_to_go_live', needs_person: READY.needs_person })
  })

  it.each([
    ['nobody has paid yet', { state: 'ready' }, /has not chosen a plan yet/],
    ['a newer version waits while an older one is live', { state: 'ready', live: READY.public_address }, /has not chosen a plan yet.*the older version/],
    ['the plan came by another way', { state: 'ready', needs_plan: false }, /one click is left.*"Go live"\. Until it is live, every new preview replaces the build that goes live\.$/],
    ['they paid while the build was still uploading', { state: 'going', needs_plan: false, preview: null }, /^It is paid, and the site is going live by itself/],
    ['the payment is being confirmed', { state: 'confirming' }, /^The payment is being confirmed.*do not send the build again/],
    ['it is on its way', { state: 'going', needs_plan: false }, /^It is paid, and the site is going live/],
    ['Blink failed and tries again', { state: 'going', needs_plan: false, problem: 'failed' }, /went wrong on Blink's side. Blink keeps trying/],
  ])('says how far it is: %s', async (_, now, next) => {
    replies[`GET /api/project/${APP}/go-live`] = { body: { live: null, needs_plan: true, problem: null, ...now } }
    const answer = await call('blink_go_live_status')
    expect(answer).toMatchObject({ state: now.state })
    expect(answer.next).toMatch(next)
    expect(answer.next).not.toContain('It is live')
    if (now.state !== 'ready' || now.needs_plan === false) expect(answer.next).not.toContain('chosen a plan')
  })

  it.each([
    ['it is live', { state: 'live', live: READY.public_address, needs_plan: false }, /^It is live/],
    ['nothing was deployed', { state: 'empty' }, /^Nothing was deployed yet/],
    ['the safety check stopped it', { state: 'going', needs_plan: false, problem: 'refused' }, /safety check stopped this site.*Don't deploy it again/],
    ['the build is gone', { state: 'going', needs_plan: false, problem: 'files_gone' }, /is gone\. Tell the user so\. Send it once more with blink_deploy and production: true/],
  ])('waits no longer when %s', async (_, now, next) => {
    replies[`GET /api/project/${APP}/go-live`] = { body: { live: null, needs_plan: true, problem: null, preview: { id: 'dep-7', url: `${READY.url}?__bpt=token` }, ...now } }
    const answer = await call('blink_go_live_status', { waitSeconds: 50 })
    expect(answer.next).toMatch(next)
    expect(JSON.stringify(answer)).not.toContain('__bpt')
    expect(sent.map((s) => s.method)).toEqual(['GET'])
  })

  it.each([500, 503, 429])('Blink gives no answer (%s): the link stays good, and the user has not failed to choose a plan', async (status) => {
    replies[`GET /api/project/${APP}/go-live`] = { status, body: { error: 'Internal error', code: 'INTERNAL' } }
    const answer = await call('blink_go_live_status')
    expect(answer.state).toBe('unknown')
    expect(answer.next).toMatch(/can't say right now.*stays good.*do not send the build again/)
    expect(answer.next).not.toMatch(/chosen a plan|Internal error/)
  })

  it('says while the user decides that a new preview takes the place of the build that waits', async () => {
    for (const needs_plan of [true, false]) {
      replies[`GET /api/project/${APP}/go-live`] = { body: { state: 'ready', live: null, needs_plan, problem: null } }
      expect((await call('blink_go_live_status')).next).toContain('Until it is live, every new preview replaces the build that goes live.')
    }
  })

  it('names the day of the plan rule in the tools it holds for', () => {
    for (const tool of [deployTools.blink_deploy, deployTools.blink_rollback]) expect(tool.description).toContain('live on Free before January 2, 2027')
  })

  it('a refusal of the key is still one', async () => {
    replies[`GET /api/project/${APP}/go-live`] = { status: 403, body: { error: 'No access to this project', code: 'FORBIDDEN' } }
    await expect(call('blink_go_live_status')).rejects.toThrow('No access')
  })

  it('never uploads secrets, dotfiles, git or packages, and names what it left out', async () => {
    for (const file of ['.env', '.env.production', '.npmrc', '.git/config', 'node_modules/a/index.js']) put(`shop/dist/${file}`, 'SECRET')
    const answer = await call('blink_deploy')
    expect(paths()).toEqual(['index.html'])
    expect(answer.skipped.sort()).toEqual(['.env', '.env.production', '.git', '.npmrc', 'node_modules'])
    expect(JSON.stringify(sent)).not.toContain(Buffer.from('SECRET').toString('base64'))
  })

  it('takes a large site through the upload the CLI uses, without the key', async () => {
    put('shop/dist/video.mp4', new Uint8Array(5_000_000))
    replies[`POST /api/project/${APP}/deploy/upload-url`] = { body: { upload_id: 'upl_1', upload_url: 'https://storage.example/put', content_type: 'application/zip', max_archive_bytes: 5e7, max_total_bytes: 5e7, max_file_bytes: 5e7, max_files: 3000 } }
    replies['PUT /put'] = { body: {} }
    await call('blink_deploy', { production: true })
    expect(sent.map((s) => `${s.method} ${s.url}`)).toEqual([`POST /api/project/${APP}/deploy/upload-url`, 'PUT https://storage.example/put', `POST /api/project/${APP}/deploy`])
    expect(sent[1].auth).toBeNull()
    expect(Object.keys(unzipSync(sent[1].bytes!)).sort()).toEqual(['index.html', 'video.mp4'])
    expect(sent[2].body).toMatchObject({ upload_id: 'upl_1', production: true })
  })

  it('passes on all of a refusal by the safety check', async () => {
    replies[`POST /api/project/${APP}/deploy`] = { status: 422, body: { error: 'x', message: 'This site was not published: it goes against Blink\'s content policy. If that is wrong, write to support@blink.new with the number rev_7.', code: 'SITE_REFUSED', hint: 'Tell the person.', docs: 'https://blink.new/api/v1/errors/SITE_REFUSED.md', retryable: false, request_id: 'dep-9', details: { review_id: 'rev_7', reason: 'collects' }, deployment_id: 'dep-9' } }
    const message = await call('blink_deploy', { production: true }).then(() => '', (e: Error) => e.message)
    for (const part of ['with the number rev_7', '"code":"SITE_REFUSED"', '"review_id":"rev_7"', '"reason":"collects"', '"deployment_id":"dep-9"', '"retryable":false']) expect(message).toContain(part)
  })

  it('asks for the folder when there are two, or none, and sends nothing', async () => {
    put('shop/out/index.html')
    await expect(call('blink_deploy')).rejects.toThrow('more than one build folder')
    rmSync(path.join(project, 'out'), { recursive: true }); rmSync(path.join(project, 'dist'), { recursive: true })
    await expect(call('blink_deploy')).rejects.toThrow('Build the app first')
    await expect(call('blink_deploy', { folder: 'nope' })).rejects.toThrow('Folder not found: nope')
    expect(sent).toEqual([])
  })
})

describe('blink_deploy stays in the project', () => {
  const refused = async (folder: string, why: string) => {
    await expect(call('blink_deploy', { folder })).rejects.toThrow(why)
    expect(sent).toEqual([])
  }

  it('refuses a folder outside, by path or through a link', async () => {
    put('other/keys/id_rsa', 'KEY')
    await refused('../other/keys', 'outside the project')
    await refused(path.join(root, 'other/keys'), 'outside the project')
    symlinkSync(path.join(root, 'other/keys'), path.join(project, 'site'))
    await refused('site', 'outside the project')
    // Its name only starts like the project's.
    put('shop-secrets/a.txt')
    await refused('../shop-secrets', 'outside the project')
  })

  it('refuses a file that is a link to outside, and leaves out one that leads to a secret', async () => {
    put('other/id_rsa', 'KEY')
    symlinkSync(path.join(root, 'other/id_rsa'), path.join(project, 'dist/a.txt'))
    await refused('dist', 'a.txt is a link to a file outside the project')
    rmSync(path.join(project, 'dist/a.txt'))
    put('shop/.env', 'SECRET')
    symlinkSync('../.env', path.join(project, 'dist/config.txt'))
    expect((await call('blink_deploy')).skipped).toEqual(['config.txt'])
    expect(paths()).toEqual(['index.html'])
  })

  it('refuses git, packages and secrets by name', async () => {
    for (const folder of ['.git', 'node_modules/a', '.blink']) {
      put(`shop/${folder}/x`)
      await refused(folder, 'no build output')
    }
  })

  it('takes the folder the server was started in when the client has no folders to tell', async () => {
    process.chdir(project)
    for (const ask of [async () => [], async () => { throw new Error('not supported') }]) {
      askRootsWith(ask)
      await call('blink_deploy')
    }
    expect(sent).toHaveLength(2)
  })

  it('never takes the home folder, or one above it, for the project', async () => {
    askRootsWith(async () => [pathToFileURL(homedir()).href, 'file:///'])
    await expect(call('blink_deploy', { folder: 'x' })).rejects.toThrow('BLINK_PROJECT_DIR')
    process.env.BLINK_PROJECT_DIR = project
    await call('blink_deploy')
    expect(sent).toHaveLength(1)
  })
})

describe('deployments', () => {
  const at = (hour: number) => `2026-12-27T${String(hour).padStart(2, '0')}:00:00.000Z`
  const row = (id: string, hour: number, extra: object = {}) => ({ id, status: 'completed', url: 'https://shop.blinkpowered.com', production: true, files_kept: true, created_at: at(hour), finished_at: at(hour), origin: { source: 'cli', production: true, commit: id.padEnd(40, '0') }, ...extra })
  const rows = [row('dep-new00000', 12), row('dep-prev0000', 11, { production: false, origin: { source: 'cli', production: false } }), row('dep-old00000', 9), row('dep-gone0000', 5, { files_kept: false })]
  const now = { deployment_id: 'dep-back0000', url: 'https://shop.blinkpowered.com', status: 'live' }
  const posts = () => sent.filter((s) => s.method === 'POST').map((s) => s.url)

  beforeEach(() => {
    replies[`GET /api/project/${APP}/deployments`] = { body: { deployments: rows, latest_production: { id: 'dep-new00000', source: 'cli' } } }
    for (const r of rows) {
      replies[`GET /api/project/${APP}/deployments/${r.id}`] = { body: r }
      for (const how of ['rollback', 'promote']) replies[`POST /api/v1/projects/${APP}/deployments/${r.id}/${how}`] = { body: { ...now, shows: r.id } }
    }
  })

  it('lists them, or reads one', async () => {
    expect((await call('blink_deployments')).deployments).toHaveLength(4)
    expect(await call('blink_deployments', { deploymentId: 'dep-old00000' })).toMatchObject({ id: 'dep-old00000' })
    await expect(call('blink_deployments', { deploymentId: 'ver-1' })).rejects.toThrow('starts with dep-')
  })

  it('rolls back to the one before the current, or the one named', async () => {
    expect(await call('blink_rollback')).toMatchObject({ rolled_back: true, shows: 'dep-old00000' })
    await call('blink_rollback', { deploymentId: 'dep-new00000' })
    expect(posts()).toEqual([`/api/v1/projects/${APP}/deployments/dep-old00000/rollback`, `/api/v1/projects/${APP}/deployments/dep-new00000/rollback`])
  })

  it('changes nothing when the files are gone, and says how to deploy the code again', async () => {
    expect(await call('blink_rollback', { deploymentId: 'dep-gone0000' })).toMatchObject({ rolled_back: false, commands: ['git checkout dep-gone0000', 'npm run build', `blink deploy ${APP} ./dist --prod`, 'git switch -'] })
    expect(posts()).toEqual([])
  })

  it('makes the newest preview live, and no production deployment', async () => {
    expect(await call('blink_promote')).toMatchObject({ promoted: true, shows: 'dep-prev0000' })
    await expect(call('blink_promote', { deploymentId: 'dep-old00000' })).rejects.toThrow('blink_rollback')
    expect(posts()).toEqual([`/api/v1/projects/${APP}/deployments/dep-prev0000/promote`])
  })
})
