import { z } from 'zod'
import { ApiError, appRequest, keyFromEnv } from '../lib/api.js'
import { currentLogin, forgetLogin, keepLogin, savedLogin, savedLogins, type SavedLogin } from '../lib/login.js'
import { fetchMe, loginOf, refuseWithNamedKey, workWith } from '../lib/me.js'
import { at } from '../shared/api-path.js'
import { logIn } from './account.js'

interface Workspace { id: string; name: string; [field: string]: unknown }

/** The login with what Blink says about it now, or undefined when its key was ended. One that is only paused says so itself. */
async function stillWorks({ api_key }: SavedLogin) {
  try {
    return loginOf(api_key, await fetchMe(api_key))
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401 || (error.code && error.code !== 'UNAUTHORIZED')) throw error
    forgetLogin(api_key)
    return undefined
  }
}

/** `balance` is missing on a server that does not send it yet, and for a token that belongs to no workspace. */
interface CreditsReply {
  data?: Array<{ time_bucket: string; total_credits: number; total_requests: number }>
  balance?: { credits_left: number; plan: string; workspace: { id: string; name: string } }
}

export const workspaceTools = {
  blink_workspace_list: {
    description: 'The workspace the key in use belongs to, and the others this computer has a login to (blink_workspace_switch)',
    inputSchema: z.object({}),
    execute: async () => {
      const reply = await appRequest('/api/workspaces') as Workspace[] | { workspaces: Workspace[] }
      const workspaces = Array.isArray(reply) ? reply : reply.workspaces
      const others = new Map(savedLogins().filter((one) => one.workspace_id && !workspaces.some(({ id }) => id === one.workspace_id)).map((one) => [one.workspace_id!, one]))
      return { workspaces, other_logins: [...others].map(([id, one]) => ({ id, name: one.workspace_name || id })) }
    },
  },
  blink_credits: {
    description: 'The credits the workspace has left, and the credits you used this calendar month (UTC)',
    inputSchema: z.object({}),
    execute: async () => {
      const { data, balance } = await appRequest('/api/usage/summary?period=month&include=balance') as CreditsReply
      const month = new Date().toISOString().slice(0, 7)
      // A month without use has no bucket, so the newest one can be an earlier month.
      const used = data?.find((bucket) => bucket.time_bucket.startsWith(month))
      return {
        ...(balance ?? { credits_left: null, see: 'https://developers.blink.new/usage' }),
        your_use: { month, credits: used?.total_credits ?? 0, requests: used?.total_requests ?? 0 },
      }
    },
  },
  blink_security_get: {
    description: 'Get per-module security policy (require auth for db, ai, storage, etc.)',
    inputSchema: z.object({ projectId: z.string() }),
    execute: async ({ projectId }: { projectId: string }) =>
      appRequest(at`/api/project/${projectId}/security`),
  },
  blink_security_set: {
    description: 'Set require_auth for a specific module (db, ai, storage, realtime, rag)',
    inputSchema: z.object({
      projectId: z.string(),
      module: z.string().describe('db, ai, storage, realtime, rag'),
      requireAuth: z.boolean(),
    }),
    execute: async (input: { projectId: string; module: string; requireAuth: boolean }) => {
      // The security PUT endpoint requires the full policy object (version + defaults + modules).
      // Fetch current policy, merge the module change, then PUT the complete valid policy.
      const current = await appRequest(at`/api/project/${input.projectId}/security`) as any
      const base = current?.policy ?? { version: 1, defaults: { require_auth: true }, modules: {} }
      const merged = {
        ...base,
        version: 1,
        defaults: base.defaults ?? { require_auth: true },
        modules: {
          ...base.modules,
          [input.module]: { ...(base.modules?.[input.module] ?? {}), require_auth: input.requireAuth },
        },
      }
      return appRequest(at`/api/project/${input.projectId}/security`, {
        method: 'PUT',
        body: { policy: merged },
      })
    },
  },
  blink_cors_set: {
    description: 'Set allowed CORS origins for a project',
    inputSchema: z.object({
      projectId: z.string(),
      origins: z.array(z.string()).describe('Allowed origin URLs'),
    }),
    execute: async (input: { projectId: string; origins: string[] }) =>
      appRequest(at`/api/project/${input.projectId}/cors`, {
        method: 'PUT',
        body: { custom_origins: input.origins },
      }),
  },
  blink_workspace_create: {
    description: 'Create a workspace. A key belongs to one workspace, so a login to the new one is saved on this computer: work in it with switch: true, or later with blink_workspace_switch.',
    inputSchema: z.object({ name: z.string(), switch: z.boolean().optional().describe('true: every tool works in the new workspace from now on') }),
    execute: async ({ name, switch: use }: { name: string; switch?: boolean }) => {
      if (use) refuseWithNamedKey('this server can\'t work in a new workspace. Leave out switch to only create it')
      const { login, ...created } = await appRequest('/api/workspaces', { body: { name, with_key: true } }) as Workspace & { login?: { api_key: string } | null }
      if (!login) return { ...created, login: null, next: `The key in use may give no second one. blink_login with workspaceId "${created.id}" signs in to it.` }
      const saved = { api_key: login.api_key, workspace_id: created.id, workspace_name: created.name, email: currentLogin()?.email }
      if (use) await workWith(saved)
      else keepLogin(saved)
      return { ...created, login: use ? 'in_use' : 'saved', ...(!use && { next: `blink_workspace_switch with workspace "${created.id}" works in it${keyFromEnv() ? ', once BLINK_API_KEY is out of this MCP server\'s env' : ''}.` }) }
    },
  },
  blink_workspace_switch: {
    description: 'Work in another workspace: every tool does from then on, and the Blink CLI on this computer too. Goes back to a saved login, or starts one: then show the user the link and the code, and call it again with waitSeconds.',
    inputSchema: z.object({
      workspace: z.string().describe('Its id, or the name of one from blink_workspace_list'),
      waitSeconds: z.number().min(0).max(50).optional().describe('Only after you showed the link: how long to wait for the user'),
    }),
    execute: async ({ workspace, waitSeconds }: { workspace: string; waitSeconds?: number }) => {
      refuseWithNamedKey('it can\'t switch: a key belongs to one workspace')
      const saved = savedLogin(workspace)
      const login = saved && await stillWorks(saved)
      if (!login) return logIn(saved?.workspace_id ?? workspace, waitSeconds)
      await workWith(login)
      return { switched: true, workspace: { id: login.workspace_id, name: login.workspace_name } }
    },
  },
  blink_workspace_members: {
    description: 'List members of a workspace',
    inputSchema: z.object({ workspaceId: z.string() }),
    execute: async ({ workspaceId }: { workspaceId: string }) =>
      appRequest(at`/api/workspaces/${workspaceId}/members`),
  },
  blink_workspace_invite: {
    description: 'Invite a user to a workspace',
    inputSchema: z.object({
      workspaceId: z.string(),
      email: z.string(),
      role: z.string().describe('admin, member, or viewer'),
    }),
    execute: async (input: { workspaceId: string; email: string; role: string }) =>
      appRequest(at`/api/workspaces/${input.workspaceId}/invites`, { body: { emails: [input.email], role: input.role } }),
  },
  blink_cors_get: {
    description: 'Get CORS configuration for a project',
    inputSchema: z.object({ projectId: z.string() }),
    execute: async ({ projectId }: { projectId: string }) =>
      appRequest(at`/api/project/${projectId}/cors`),
  },
  blink_usage: {
    description: 'Get usage summary for a billing period',
    inputSchema: z.object({ period: z.string().optional().default('month').describe('e.g. month, week') }),
    execute: async ({ period }: { period?: string }) =>
      appRequest(at`/api/usage/summary?period=${period ?? 'month'}`),
  },
}
