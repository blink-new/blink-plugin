/** The people tools: what each one sends, and what it refuses to send before the user agreed. */
import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import { ApiError } from './lib/api'
import { allTools } from './tools/index'

interface Sent { method: string; path: string; body?: unknown }
const sent: Sent[] = []
let replies: Record<string, { status?: number; body: unknown }> = {}
const realFetch = globalThis.fetch
const realKey = process.env.BLINK_API_KEY
const realProject = process.env.BLINK_PROJECT_DIR
const folder = mkdtempSync(join(tmpdir(), 'blink-mcp-'))

beforeEach(() => {
  sent.length = 0
  replies = { 'GET /api/workspaces': { body: [{ id: 'wsp_1', name: 'Acme' }] } }
  process.env.BLINK_API_KEY = 'blnk_ak_test'
  process.env.BLINK_PROJECT_DIR = folder
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    const { pathname, search } = new URL(url)
    const method = init.method ?? 'GET'
    sent.push({ method, path: pathname + search, ...(init.body && { body: init.body instanceof FormData ? 'a file' : JSON.parse(String(init.body)) }) })
    const reply = replies[`${method} ${pathname}`] ?? { body: { ok: true } }
    return Response.json(reply.body, { status: reply.status ?? 200 })
  }) as typeof fetch
})
afterEach(() => {
  globalThis.fetch = realFetch
  if (realKey === undefined) delete process.env.BLINK_API_KEY
  else process.env.BLINK_API_KEY = realKey
  if (realProject === undefined) delete process.env.BLINK_PROJECT_DIR
  else process.env.BLINK_PROJECT_DIR = realProject
})
process.on('exit', () => rmSync(folder, { recursive: true, force: true }))

async function call(name: string, input: Record<string, unknown> = {}): Promise<any> {
  const tool = (allTools as Record<string, unknown>)[name] as { inputSchema: z.ZodType; execute: (input: any) => Promise<unknown> }
  return tool.execute(tool.inputSchema.parse(input))
}
const changes = () => sent.filter((one) => one.method !== 'GET')
const APP = 'shop-a1b2c3d4', at = `/api/projects/${APP}`, W = '/api/workspaces/wsp_1'

describe('each change goes to its route', () => {
  it.each<[string, Record<string, unknown>, Sent]>([
    ['blink_users_add', { projectId: APP, email: 'ana@acme.dev' }, { method: 'POST', path: `${at}/users`, body: { email: 'ana@acme.dev' } }],
    ['blink_users_add', { projectId: APP }, { method: 'POST', path: `${at}/users`, body: {} }],
    ['blink_users_action', { projectId: APP, userId: 'usr_1', action: 'block' }, { method: 'PUT', path: `${at}/users/usr_1`, body: { blocked: true } }],
    ['blink_users_action', { projectId: APP, userId: 'usr_1', action: 'unblock' }, { method: 'PUT', path: `${at}/users/usr_1`, body: { blocked: false } }],
    ['blink_users_action', { projectId: APP, userId: 'usr_1', action: 'sign_out' }, { method: 'POST', path: `${at}/users/usr_1`, body: { action: 'sign_out' } }],
    ['blink_users_delete', { projectId: APP, userId: 'usr_1', confirm: true }, { method: 'DELETE', path: `${at}/users/usr_1` }],
    ['blink_project_team_invite', { projectId: APP, emails: ['a@x.dev'], role: 'admin' }, { method: 'POST', path: `${at}/invites`, body: { emails: ['a@x.dev'], role: 'admin' } }],
    ['blink_project_team_change', { projectId: APP, change: 'make_user', id: 'u1' }, { method: 'PUT', path: `${at}/users/u1`, body: { role: 'user' } }],
    ['blink_project_team_change', { projectId: APP, change: 'remove', id: 'u1', confirm: true }, { method: 'DELETE', path: `${at}/users/u1` }],
    ['blink_project_team_change', { projectId: APP, change: 'cancel_invitation', id: 'inv_1' }, { method: 'DELETE', path: `${at}/invites/inv_1` }],
    ['blink_project_move', { projectId: APP, toWorkspaceId: 'wsp_2' }, { method: 'POST', path: `${at}/transfer`, body: { target_workspace_id: 'wsp_2' } }],
    ['blink_project_delete', { projectId: APP, confirm: true }, { method: 'DELETE', path: at }],
    ['blink_project_delete', { projectId: APP, withFiles: true, confirm: true }, { method: 'DELETE', path: at, body: { files: true } }],
    ['blink_workspace_invite', { email: 'a@x.dev', emails: ['b@x.dev'], role: 'member' }, { method: 'POST', path: `${W}/invites`, body: { emails: ['a@x.dev', 'b@x.dev'], role: 'member' } }],
    ['blink_workspace_invitation', { invitationId: 'winv_1', action: 'resend' }, { method: 'POST', path: `${W}/invites/winv_1/resend` }],
    ['blink_workspace_invitation', { invitationId: 'winv_1', action: 'cancel' }, { method: 'DELETE', path: `${W}/invites/winv_1` }],
    ['blink_workspace_invite_link', { action: 'set', role: 'member' }, { method: 'POST', path: `${W}/invite-link`, body: { default_role: 'member' } }],
    ['blink_workspace_invite_link', { action: 'renew' }, { method: 'POST', path: `${W}/invite-link/regenerate` }],
    ['blink_workspace_invite_link', { action: 'off' }, { method: 'DELETE', path: `${W}/invite-link` }],
    ['blink_workspace_member_change', { userId: 'u1', change: 'viewer' }, { method: 'PATCH', path: `${W}/members/u1`, body: { role: 'viewer' } }],
    ['blink_workspace_member_change', { userId: 'u1', change: 'remove', confirm: true }, { method: 'DELETE', path: `${W}/members/u1` }],
    ['blink_workspace_update', { name: 'New' }, { method: 'PATCH', path: W, body: { name: 'New' } }],
    ['blink_workspace_update', { logoFile: 'none' }, { method: 'DELETE', path: `${W}/logo` }],
    ['blink_workspace_hand_over', { userId: 'u1', confirmName: 'Acme' }, { method: 'POST', path: `${W}/transfer-ownership`, body: { new_owner_id: 'u1', confirm_name: 'Acme' } }],
    ['blink_workspace_leave', { confirm: true }, { method: 'POST', path: `${W}/leave` }],
    ['blink_workspace_delete', { confirmName: 'Acme & Co' }, { method: 'DELETE', path: `${W}?confirm_name=Acme%20%26%20Co` }],
  ])('%s %j', async (name, input, expected) => {
    await call(name, input)
    expect(changes()).toEqual([expected])
  })
})

it.each([
  ['blink_users_delete', { projectId: APP, userId: 'usr_1' }], ['blink_project_delete', { projectId: APP }], ['blink_project_team_change', { projectId: APP, change: 'remove', id: 'u1' }],
  ['blink_workspace_member_change', { userId: 'u1', change: 'remove' }], ['blink_workspace_leave', {}],
])('%s sends nothing before the user agreed', async (name, input) => {
  await expect(call(name, input)).rejects.toMatchObject({ code: 'CONFIRMATION_NEEDED' })
  expect(sent).toEqual([])
})

describe('the app’s users', () => {
  it('are asked for by their own list, and named only on request', async () => {
    await call('blink_users_list', { projectId: APP })
    await call('blink_users_list', { projectId: APP, search: 'a&b', fields: ['email', 'name'], blocked: false, limit: 5, cursor: 'abc', sort: 'joined' })
    await call('blink_users_get', { projectId: APP, userId: 'usr_1' })
    await call('blink_users_get', { projectId: APP, userId: 'usr_1', fields: ['phone'] })
    const [first, second, ...one] = sent.map(({ path }) => path)
    expect([first, ...one]).toEqual([`${at}/users?who=app`, `${at}/users/usr_1`, `${at}/users/usr_1?fields=phone`])
    expect(Object.fromEntries(new URLSearchParams(second.split('?')[1]))).toEqual({ who: 'app', fields: 'email,name', search: 'a&b', blocked: 'false', limit: '5', cursor: 'abc', sort: 'joined' })
  })
})

describe('members', () => {
  it('come with the open invitations for whoever may see them, and without for the rest', async () => {
    replies[`GET ${W}/members`] = { body: [{ user_id: 'u1' }] }
    replies[`GET ${W}/invites`] = { body: [{ id: 'winv_1' }] }
    expect(await call('blink_workspace_members')).toEqual({ members: [{ user_id: 'u1' }], open_invitations: [{ id: 'winv_1' }] })
    replies[`GET ${W}/invites`] = { status: 403, body: { error: 'Only owner or admin' } }
    expect(await call('blink_workspace_members')).toEqual({ members: [{ user_id: 'u1' }] })
    replies[`GET ${W}/invites`] = { status: 500, body: { error: 'away' } }
    await expect(call('blink_workspace_members')).rejects.toThrow('away')
  })

  it('of several workspaces need a name', async () => {
    replies['GET /api/workspaces'] = { body: [{ id: 'wsp_1', name: 'Acme' }, { id: 'wsp_2', name: 'Two' }] }
    await expect(call('blink_workspace_members')).rejects.toThrow('Two (wsp_2)')
    await call('blink_workspace_members', { workspaceId: 'wsp_2' })
    expect(sent.at(-1)?.path).toBe('/api/workspaces/wsp_2/invites')
  })
})

describe('blink_project_update', () => {
  it('sends each setting to its route and answers them as one', async () => {
    const icon = join(folder, 'i.png')
    writeFileSync(icon, 'png')
    replies = { [`PATCH ${at}`]: { body: { name: 'Shop', hide_blink_badge: true, user_id: 'u' } }, [`POST ${at}/slug`]: { body: { slug: 'new', credits_charged: 1 } }, [`POST ${at}/icon`]: { body: { icon_url: 'https://x/i.png' } }, [`PATCH ${at}/workspace-access`]: { body: { workspace_access: 'view' } } }
    expect(await call('blink_project_update', { projectId: APP, name: 'Shop', badge: false, slug: 'new', iconFile: icon, workspaceAccess: 'view' }))
      .toEqual({ id: APP, workspace_access: 'view', name: 'Shop', hide_blink_badge: true, slug: 'new', credits_charged: 1, icon_url: 'https://x/i.png' })
    expect(sent.map(({ method, path, body }) => [method, path, body])).toEqual([
      ['PATCH', `${at}/workspace-access`, { workspace_access: 'view' }], ['PATCH', at, { name: 'Shop', hide_blink_badge: true }], ['POST', `${at}/slug`, { slug: 'new' }], ['POST', `${at}/icon?type=web`, 'a file'],
    ])
  })

  it('a refusal keeps its code and says what was changed before it', async () => {
    replies[`POST ${at}/slug`] = { status: 409, body: { error: 'Slug is already taken', code: 'SLUG_TAKEN' } }
    const error = await call('blink_project_update', { projectId: APP, name: 'Shop', slug: 'taken' }).catch((e) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect([error.code, error.message]).toEqual(['SLUG_TAKEN', expect.stringContaining('Changed already: name.')])
  })

  it('reads no file but a picture, and sends nothing when there is nothing to change', async () => {
    await expect(call('blink_project_update', { projectId: APP, iconFile: '/etc/passwd' })).rejects.toThrow('not a picture')
    const elsewhere = mkdtempSync(join(tmpdir(), 'blink-elsewhere-'))
    writeFileSync(join(elsewhere, 'i.png'), 'png')
    await expect(call('blink_project_update', { projectId: APP, iconFile: join(elsewhere, 'i.png') })).rejects.toThrow('outside the project')
    await expect(call('blink_workspace_update', { logoFile: join(elsewhere, 'i.png') })).rejects.toThrow('outside the project')
    rmSync(elsewhere, { recursive: true, force: true })
    await expect(call('blink_project_update', { projectId: APP })).rejects.toThrow('Nothing was changed')
    expect(sent).toEqual([])
  })
})

it('an id that would lead to another address changes nothing', async () => {
  for (const id of ['..', '../..', '']) {
    await expect(call('blink_users_delete', { projectId: APP, userId: id, confirm: true })).rejects.toThrow('nothing was sent')
    await expect(call('blink_project_team_change', { projectId: APP, change: 'remove', id, confirm: true })).rejects.toThrow('nothing was sent')
    await expect(call('blink_workspace_invitation', { invitationId: id, action: 'cancel' })).rejects.toThrow('nothing was sent')
    await expect(call('blink_workspace_member_change', { userId: id, change: 'remove', confirm: true })).rejects.toThrow('nothing was sent')
  }
  expect(changes()).toEqual([])
})
