import { z } from 'zod'
import { ApiError, appRequest, openRequest } from '../lib/api.js'
import { confirmed, confirmInput } from '../lib/confirm.js'
import { imageForm } from '../lib/image.js'
import { readSignups, saveSignup, type SharedLink, type Signup } from '../lib/signups.js'
import { claimLink, stillShared } from '../lib/two-links.js'
import { at } from '../shared/api-path.js'

const CLAIM_GRANT = 'urn:workos:agent-auth:grant-type:claim'

/** Clients end a tool call after a minute, and Blink asks not to be asked more often than this. */
const POLL_MS = 5_000

const failed = (status: number, reply: any): Error =>
  new Error(`${reply.error ?? `HTTP ${status}`}${reply.code ? `\n${JSON.stringify({ code: reply.code, docs: reply.docs, retryable: reply.retryable ?? false })}` : ''}`)

/** Another link; the one before stops working. */
async function newClaimLink(signup: Signup) {
  const { status, reply } = await openRequest('/api/agent/identity/claim', { claim_token: signup.claim_token })
  if (status !== 200) throw failed(status, reply)
  const next = { ...signup, claim_link: reply.claim_link as string }
  saveSignup(next)
  return claimLink(next)
}

/** What the claim is at now, as Blink answers it. With `waitSeconds` it asks until the user is done or the time is up. */
async function claimReply(signup: Signup, waitSeconds = 0) {
  const until = Date.now() + waitSeconds * 1000
  for (;;) {
    const { status, reply } = await openRequest('/api/oauth/token', new URLSearchParams({ grant_type: CLAIM_GRANT, claim_token: signup.claim_token }))
    const waiting = reply.error === 'authorization_pending' || reply.error === 'slow_down'
    if (!waiting || Date.now() + POLL_MS > until) return { status, reply, waiting }
    await new Promise((done) => setTimeout(done, POLL_MS))
  }
}

/** Said before anything else is done: whoever found the link first has the project, and sees all that comes after. */
const claimedReply = (signup: Signup) => ({
  status: 'claimed', projectId: signup.project_id, claimed_by: signup.claimed_by, key_ends_at: signup.key_ends_at, ...stillShared(signup.shared_link),
  tell_the_user: `${signup.claimed_by ?? 'Somebody'} claimed the project. If that was not the user or somebody they know, stop working on it: whoever claimed it sees everything in it.`,
  note: 'This computer holds the new key. It opens this project only.',
})

interface ProjectChange { projectId: string; name?: string; description?: string; visibility?: string; badge?: boolean; slug?: string; iconFile?: string; workspaceAccess?: string }

/** One request for each route a setting belongs to. What was made before a refusal is said with it: nothing is taken back. */
async function updateProject({ projectId, badge, slug, iconFile, workspaceAccess, ...plain }: ProjectChange) {
  const here = at`/api/projects/${projectId}`
  const body = Object.fromEntries(Object.entries({ ...plain, hide_blink_badge: badge === undefined ? undefined : !badge }).filter(([, value]) => value !== undefined))
  const formData = iconFile && iconFile !== 'none' ? await imageForm(iconFile, ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']) : undefined
  const changes: Array<[string, () => Promise<any>]> = []
  if (workspaceAccess !== undefined) changes.push(['workspaceAccess', () => appRequest(`${here}/workspace-access`, { method: 'PATCH', body: { workspace_access: workspaceAccess } })])
  if (Object.keys(body).length) changes.push([Object.keys(body).join(', '), async () => { const reply = await appRequest(here, { method: 'PATCH', body }) as Record<string, unknown>; return Object.fromEntries(Object.keys(body).map((key) => [key, reply?.[key] ?? body[key]])) }])
  if (slug !== undefined) changes.push(['slug', () => appRequest(`${here}/slug`, { method: 'POST', body: { slug } })])
  if (iconFile !== undefined) changes.push(['icon', async () => ({ icon_url: ((await appRequest(`${here}/icon?type=web`, { method: formData ? 'POST' : 'DELETE', form: formData })) as { icon_url?: string }).icon_url ?? null })])
  if (!changes.length) throw new Error('Name what to change. Nothing was changed.')
  let changed: Record<string, unknown> = {}
  const done: string[] = []
  for (const [what, send] of changes) {
    try { changed = { ...changed, ...(await send()) } } catch (error) {
      if (done.length && error instanceof ApiError) error.message += `\nChanged already: ${done.join(', ')}.`
      throw error
    }
    done.push(what)
  }
  return { id: projectId, ...changed }
}

const PROJECTS_AT_ONCE = 100

async function listProjects({ limit, offset }: { limit: number; offset: number }) {
  const { projects, total, has_more } = await appRequest(`/api/v1/projects?limit=${limit}&offset=${offset}`) as { projects: unknown[]; total?: number; has_more?: boolean }
  // An account's own key gets all of them in one reply, without a total.
  return { projects, count: total ?? projects.length, ...(has_more && { next: `There are more. Call blink_project_list again with offset: ${offset + limit}.` }) }
}

export const projectTools = {
  blink_project_start: {
    description: 'Start a Blink project without an account or key: works at once, no browser. For a database, sign-in and pictures, for a user who has or wants no account, and when nobody answers. A backend, an API and a live site need an account, so when the user asks for one of those and nobody is signed in, call blink_login first. Returns the project id, the publishable key for the SDK, and two links: share is for anyone, claim only for the user, who has to claim the project within 72 hours or Blink deletes it. Say which is which. If the user is signed in, use blink_project_create instead.',
    inputSchema: z.strictObject({ name: z.string().describe('Project name'), mobile: z.boolean().optional().describe('true for an Expo app') }),
    execute: async ({ name, mobile }: { name: string; mobile?: boolean }) => {
      const { status, reply } = await openRequest('/api/agent/identity', {
        type: 'anonymous', project_name: name, tech_stack: mobile ? 'expo-react-native' : 'vite-react', ref: 'mcp',
      })
      if (status !== 201) throw failed(status, reply)
      const signup: Signup = { project_id: reply.project.id, api_key: reply.api_key, claim_token: reply.claim_token, claim_link: reply.claim_link, expires_at: reply.project.expires_at }
      saveSignup(signup)
      return {
        projectId: signup.project_id, name: reply.project.name, publishableKey: reply.project.publishable_key,
        share: { url: reply.project.preview_url, note: 'For anyone, once blink_deploy has put the app there. It opens after a short notice.' }, previewUrl: reply.project.preview_url,
        capabilities: reply.capabilities, limits: reply.limits, claim: claimLink(signup),
        next: [`npx @blinkdotnew/cli@latest link ${signup.project_id}`, 'npx @blinkdotnew/cli@latest deploy'],
      }
    },
  },
  blink_project_claim: {
    description: 'For a project started with blink_project_start: its claim link for the user, or, once somebody has claimed it, who that was and the switch to its new key, which ends after 30 days. Call it when a tool answers CLAIM_REQUIRED, when you are done, and within an hour after the user claimed it. Show the link first; with waitSeconds it then waits for the user.',
    inputSchema: z.strictObject({
      projectId: z.string(),
      newLink: z.boolean().optional().describe('true only when the link went to somebody it was not meant for: the old one stops working'),
      waitSeconds: z.number().min(0).max(50).optional().describe('Only after you showed the link: how long to wait for the user'),
    }),
    execute: async ({ projectId, newLink, waitSeconds }: { projectId: string; newLink?: boolean; waitSeconds?: number }) => {
      const signup = readSignups()[projectId]
      if (!signup) throw new Error(`${projectId} was not started without an account on this computer.`)
      if (signup.claimed) return claimedReply(signup)
      const { status, reply, waiting } = await claimReply(signup, newLink ? 0 : waitSeconds)
      if (reply.access_token) {
        const claimed: Signup = {
          ...signup, api_key: reply.access_token, claimed: true,
          ...(reply.claimed_by && { claimed_by: reply.claimed_by }), ...(reply.expires_in && { key_ends_at: new Date(Date.now() + reply.expires_in * 1000).toISOString() }),
          ...(reply.shared_link && { shared_link: { url: reply.shared_link.url, until: reply.shared_link.until, note: reply.shared_link.note } }),
        }
        saveSignup(claimed)
        return claimedReply(claimed)
      }
      if (!waiting) throw new Error(reply.error_description ?? `HTTP ${status}`)
      const claim = newLink ? await newClaimLink(signup) : claimLink(signup)
      return {
        status: 'unclaimed', projectId, claim,
        needs_person: { url: claim.url, why: 'Only a person can claim a project: they sign in, and it is theirs.', expires_at: claim.project_ends_at },
        next: 'Show the user the link. Then call this tool again with waitSeconds: 50, or go on with your work and ask later.',
      }
    },
  },
  blink_project_shared_link: {
    description: 'The link of a claimed project that anyone may still open, in the first 72 hours of a project started without an account, and until when. It shows the version from before the claim. null: only members open the preview. close: true closes it for good. It also ends when the app is published or made private.',
    inputSchema: z.strictObject({ projectId: z.string(), close: z.boolean().optional(), ...confirmInput }),
    execute: async ({ projectId, close, confirm }: { projectId: string; close?: boolean; confirm?: boolean }) => {
      const path = at`/api/project/${projectId}/shared-link`
      if (close) confirmed(`This closes the shared link of ${projectId} for good: whoever has it can no longer open the app, only members of the project can.`, { confirm })
      const { shared_link } = await appRequest(path, close ? { method: 'DELETE' } : {}) as { shared_link: SharedLink | null }
      return { projectId, shared_link, ...(close && { closed: true }) }
    },
  },
  blink_project_list: {
    description: 'List the projects of the workspace, the last changed first, up to 100 at once. live_url is the public address of a live site, preview_url the newest preview, which only members open; the one a project does not have is null. `count` says how many there are in all; while there are more, `next` says how to read on.',
    inputSchema: z.strictObject({
      limit: z.number().int().min(1).max(PROJECTS_AT_ONCE).optional().default(PROJECTS_AT_ONCE), offset: z.number().int().min(0).optional().default(0).describe('How many to pass over: 100 for the second hundred'),
    }),
    execute: listProjects,
  },
  blink_project_create: {
    description: 'Create an empty Blink project under exactly this name. No AI runs and no credits are spent.',
    inputSchema: z.strictObject({
      name: z.string().describe('Project name, kept as typed'),
      mobile: z.boolean().optional().describe('true for an Expo app. Default: a web app'),
      region: z.enum(['us', 'eu']).optional().describe('Where the database is. It cannot be moved later. eu needs a plan that has it. Default: us'),
      visibility: z.enum(['public', 'private']).optional().describe('Default: private on paid plans, public on free'),
      description: z.string().optional(),
      dataSpaceId: z.string().optional().describe('A data space the project starts with, so it shares its tables, users and files. Default: its own, empty'),
    }),
    execute: async ({ mobile, dataSpaceId, ...plain }: { name: string; mobile?: boolean; region?: 'us' | 'eu'; visibility?: 'public' | 'private'; description?: string; dataSpaceId?: string }) => {
      try {
        const reply = await appRequest('/api/v1/projects', { body: { ...plain, ...(mobile && { tech_stack: 'expo-react-native' }), ...(dataSpaceId && { data_space_from: dataSpaceId }) } }) as { project?: unknown }
        return reply.project ?? reply
      } catch (error) {
        // Never the older /api/projects/create: it charges a credit and lets AI pick the name.
        if (error instanceof ApiError && (error.status === 405 || (error.status === 404 && !error.code))) throw new Error('This Blink server cannot create a project by name yet. Nothing was created.')
        throw error
      }
    },
  },
  blink_project_get: {
    description: 'Get project details by ID',
    inputSchema: z.strictObject({ projectId: z.string() }),
    execute: async ({ projectId }: { projectId: string }) =>
      appRequest(at`/api/v1/projects/${projectId}`),
  },
  blink_project_update: {
    description: 'Change a project: name, description, who may open it, its address, icon, the "Made with Blink" badge, and what the members of its workspace may do in it. A new address (slug) costs 1 credit and the old one stops working. Several changes are made one after the other; if one is refused, the answer says which were made.',
    inputSchema: z.strictObject({
      projectId: z.string(),
      name: z.string().optional(),
      description: z.string().optional(),
      visibility: z.enum(['public', 'private']).optional(),
      badge: z.boolean().optional().describe('false hides the "Made with Blink" badge (needs a paid plan)'),
      slug: z.string().optional().describe('The address. Costs 1 credit'),
      iconFile: z.string().optional().describe('Path of a PNG, JPEG, WebP or SVG in the project, or "none" to remove the icon'),
      workspaceAccess: z.enum(['edit', 'view', 'restricted']).optional().describe('view and restricted need the Business plan. Needs a key with the permission admin'),
    }),
    execute: updateProject,
  },
  blink_project_move: {
    description: 'Move a project to another workspace. A person has to agree on one page: the answer carries the link.',
    inputSchema: z.strictObject({ projectId: z.string(), toWorkspaceId: z.string() }),
    execute: async ({ projectId, toWorkspaceId }: { projectId: string; toWorkspaceId: string }) =>
      appRequest(at`/api/projects/${projectId}/transfer`, { method: 'POST', body: { target_workspace_id: toWorkspaceId } }),
  },
  blink_project_delete: {
    description: 'Delete a project: its site, backend and database stop working. withFiles deletes every file it stored too, for good (needs a key with the permission admin).',
    inputSchema: z.strictObject({ projectId: z.string(), withFiles: z.boolean().optional(), ...confirmInput }),
    execute: async ({ projectId, withFiles, confirm }: { projectId: string; withFiles?: boolean; confirm?: boolean }) => {
      confirmed(`This deletes the project ${projectId}. Its site, backend and database stop working.${withFiles ? ' Every file it stored is deleted for good.' : ''}`, { confirm })
      return appRequest(at`/api/projects/${projectId}`, { method: 'DELETE', ...(withFiles && { body: { files: true } }) })
    },
  },
  blink_project_keys: {
    description: 'Get the publishable API key for a project (blnk_pk_...). Required to initialize the Blink SDK in your app. Call this after blink_project_create.',
    inputSchema: z.strictObject({ projectId: z.string() }),
    execute: async ({ projectId }: { projectId: string }) =>
      appRequest(at`/api/project/${projectId}/api-keys/reveal`, {
        method: 'POST',
        body: { type: 'publishable' },
      }),
  },
}
