import { z } from 'zod'
import { ApiError, appRequest, keyFromEnv } from '../lib/api.js'
import { CONSOLE_URL } from '../lib/console.js'
import { currentLogin, forgetLogin, keepLogin, savedLogin, savedLogins, type SavedLogin } from '../lib/login.js'
import { fetchMe, loginOf, refuseWithNamedKey, workWith } from '../lib/me.js'
import { withPlanName } from '../lib/plans.js'
import { at } from '../shared/api-path.js'
import { logIn } from './account.js'
import { moment } from './ai-gateway.js'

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

const USAGE = { project: 'by-project', model: 'by-model', day: 'daily', person: 'by-person', call: 'history' } as const
interface UsageInput { period?: string; by?: keyof typeof USAGE; since?: string; until?: string; limit?: number; offset?: number; everyone?: boolean }
async function usage({ period, by, since, until, limit, offset, everyone }: UsageInput) {
  // The list of people has no smaller scope.
  const scope: Record<string, string> = everyone || by === 'person' ? { scope: 'workspace' } : {}
  if (!by) return appRequest(at`/api/usage/summary?${new URLSearchParams({ period: period ?? 'month', ...scope })}`)
  const page = by === 'call' ? { limit: limit ?? 50, offset } : {}
  const query = Object.entries({ start_date: moment(since ?? '30d'), end_date: moment(until), ...page, ...scope }).flatMap(([name, value]) => (value === undefined ? [] : [[name, String(value)]]))
  const { data } = await appRequest(at`/api/usage/${USAGE[by]}?${new URLSearchParams(query)}`) as { data: unknown[] }
  return { data, ...(by === 'call' && data.length === page.limit && { next: `There may be more: call it again with offset ${(offset ?? 0) + data.length}.` }) }
}

export const workspaceTools = {
  blink_workspace_list: {
    description: 'The workspace the key in use belongs to, and the others this computer has a login to (blink_workspace_switch)',
    inputSchema: z.strictObject({}),
    execute: async () => {
      const reply = await appRequest('/api/workspaces') as Workspace[] | { workspaces: Workspace[] }
      const workspaces = Array.isArray(reply) ? reply : reply.workspaces
      const others = new Map(savedLogins().filter((one) => one.workspace_id && !workspaces.some(({ id }) => id === one.workspace_id)).map((one) => [one.workspace_id!, one]))
      return { workspaces: workspaces.map((one) => withPlanName(one, one.tier)), other_logins: [...others].map(([id, one]) => ({ id, name: one.workspace_name || id })) }
    },
  },
  blink_credits: {
    description: 'The credits the workspace has left, and the credits you used this calendar month (UTC)',
    inputSchema: z.strictObject({}),
    execute: async () => {
      const { data, balance } = await appRequest('/api/usage/summary?period=month&include=balance') as CreditsReply
      const month = new Date().toISOString().slice(0, 7)
      // A month without use has no bucket, so the newest one can be an earlier month.
      const used = data?.find((bucket) => bucket.time_bucket.startsWith(month))
      return {
        ...(balance ?? { credits_left: null, see: `${CONSOLE_URL}/usage` }),
        your_use: { month, credits: used?.total_credits ?? 0, requests: used?.total_requests ?? 0 },
      }
    },
  },
  blink_security_get: {
    description: 'Get per-module security policy (require auth for db, ai, storage, etc.)',
    inputSchema: z.strictObject({ projectId: z.string() }),
    execute: async ({ projectId }: { projectId: string }) =>
      appRequest(at`/api/project/${projectId}/security`),
  },
  blink_security_set: {
    description: 'Say whether a module needs a signed-in user, or how many of your credits one person may spend on AI a day. Tables have their own rules: blink_security_table. Opening a module to people without an account, and a higher limit, take the key\'s permission `admin`: without it the answer is one link for the user.',
    inputSchema: z.strictObject({
      projectId: z.string(),
      module: z.string().optional().describe('db, ai, storage, realtime, rag, notifications, analytics, data, queue, sandbox, agent, or defaults for every module without its own setting'),
      requireAuth: z.boolean().optional(),
      dailyAiCredits: z.number().int().min(0).optional().describe("For each user of the app and day. 0: they can't use AI, only the user's own server can. It limits no key: that is limitUsd of blink_api_key_create"),
    }),
    execute: async (input: { projectId: string; module?: string; requireAuth?: boolean; dailyAiCredits?: number }) => {
      if (!input.module !== (input.requireAuth === undefined)) throw new Error('module and requireAuth go together. Nothing was changed.')
      if (!input.module && input.dailyAiCredits === undefined) throw new Error('Name what to change. Nothing was changed.')
      // PATCH leaves everything it does not name as it is stored. The policy a GET shows can differ from the stored one, so it never goes back whole.
      return appRequest(at`/api/project/${input.projectId}/security`, {
        method: 'PATCH',
        body: {
          ...(input.module && { module: input.module, require_auth: input.requireAuth }),
          ...(input.dailyAiCredits !== undefined && { ai_daily_credits_per_user: input.dailyAiCredits }),
        },
      })
    },
  },
  blink_cors_set: {
    description: "Replace the list of web addresses whose requests Blink accepts without a key. The list is no lock: a request with the project's publishable key or a signed-in person's token is accepted from any address, and the security rules protect the data. Blink's sign-in may also send people back to these addresses, signed in, so name only sites the user controls. A new address takes the key's permission `admin`: without it the answer is one link for the user.",
    inputSchema: z.strictObject({
      projectId: z.string(),
      origins: z.array(z.string()).describe('Every address to keep, with https and without a path. An empty list removes them all'),
    }),
    execute: async (input: { projectId: string; origins: string[] }) =>
      appRequest(at`/api/project/${input.projectId}/cors`, {
        method: 'PUT',
        body: { custom_origins: input.origins },
      }),
  },
  blink_workspace_create: {
    description: 'Create a workspace. A key belongs to one workspace, so a login to the new one is saved on this computer: work in it with switch: true, or later with blink_workspace_switch.',
    inputSchema: z.strictObject({ name: z.string(), switch: z.boolean().optional().describe('true: every tool works in the new workspace from now on') }),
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
    inputSchema: z.strictObject({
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
  blink_cors_get: {
    description: 'List the web addresses whose requests Blink accepts without a key. An empty list lets nobody else in, and the list is no lock',
    inputSchema: z.strictObject({ projectId: z.string() }),
    execute: async ({ projectId }: { projectId: string }) =>
      appRequest(at`/api/project/${projectId}/cors`),
  },
  blink_usage: {
    description: 'The credits the user behind this key used in this workspace: a sum for each period, or, with by, split by project, model, day or single call. Everybody’s (by: "person", or everyone: true) is for the owner and admins of the workspace, and a key needs the permission admin. What AI calls cost in dollars is in blink_ai_spend.',
    inputSchema: z.strictObject({
      period: z.enum(['hour', 'day', 'week', 'month']).optional().describe('Without by. Default: month'),
      by: z.enum(['project', 'model', 'day', 'person', 'call']).optional(),
      everyone: z.boolean().optional().describe('true: the whole workspace, not only this user'),
      since: z.string().optional().describe('With by: 24h, 7d, 2w or a date. Default: 30d'), until: z.string().optional(),
      limit: z.number().int().min(1).max(200).optional().describe('With by: "call". Default 50'), offset: z.number().int().min(0).optional().describe('With by: "call": go on after this many'),
    }),
    execute: usage,
  },
}
