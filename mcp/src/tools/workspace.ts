import { z } from 'zod'
import { appRequest } from '../lib/api.js'
import { at } from '../shared/api-path.js'
import { moment } from './ai-gateway.js'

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
    description: 'List all workspaces you belong to',
    inputSchema: z.object({}),
    execute: async () => appRequest('/api/workspaces'),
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
    description: 'Say whether a module needs a signed-in user, or how many of your credits one signed-in person may spend on AI a day. Tables have their own rules: blink_security_table.',
    inputSchema: z.object({
      projectId: z.string(),
      module: z.string().optional().describe('db, ai, storage, realtime, rag, notifications, analytics, data, queue, sandbox, agent, or defaults for every module without its own setting'),
      requireAuth: z.boolean().optional(),
      dailyAiCredits: z.number().int().positive().optional(),
    }),
    execute: async (input: { projectId: string; module?: string; requireAuth?: boolean; dailyAiCredits?: number }) => {
      if (!input.module !== (input.requireAuth === undefined)) throw new Error('module and requireAuth go together. Nothing was changed.')
      if (!input.module && !input.dailyAiCredits) throw new Error('Name what to change. Nothing was changed.')
      // PATCH leaves everything it does not name as it is stored. The policy a GET shows can differ from the stored one, so it never goes back whole.
      return appRequest(at`/api/project/${input.projectId}/security`, {
        method: 'PATCH',
        body: {
          ...(input.module && { module: input.module, require_auth: input.requireAuth }),
          ...(input.dailyAiCredits && { ai_daily_credits_per_user: input.dailyAiCredits }),
        },
      })
    },
  },
  blink_cors_set: {
    description: "Replace the list of web addresses whose requests Blink accepts without a key. The list is no lock: a request with the project's publishable key or a signed-in person's token is accepted from any address, and the security rules protect the data. Blink's sign-in may also send people back to these addresses, signed in, so name only sites the user controls.",
    inputSchema: z.object({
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
    description: 'Create a new workspace',
    inputSchema: z.object({ name: z.string() }),
    execute: async ({ name }: { name: string }) =>
      appRequest('/api/workspaces', { body: { name } }),
  },
  blink_workspace_switch: {
    description: 'Switch active workspace',
    inputSchema: z.object({ workspaceId: z.string() }),
    execute: async ({ workspaceId }: { workspaceId: string }) =>
      appRequest('/api/workspaces/switch', { body: { workspace_id: workspaceId } }),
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
    description: 'List the web addresses whose requests Blink accepts without a key. An empty list lets nobody else in, and the list is no lock',
    inputSchema: z.object({ projectId: z.string() }),
    execute: async ({ projectId }: { projectId: string }) =>
      appRequest(at`/api/project/${projectId}/cors`),
  },
  blink_usage: {
    description: 'The credits the user behind this key used in this workspace: a sum for each period, or, with by, split by project, model, day or single call. Everybody’s (by: "person", or everyone: true) is for the owner and admins of the workspace, and a key needs the permission admin. What AI calls cost in dollars is in blink_ai_spend.',
    inputSchema: z.object({
      period: z.enum(['hour', 'day', 'week', 'month']).optional().describe('Without by. Default: month'),
      by: z.enum(['project', 'model', 'day', 'person', 'call']).optional(),
      everyone: z.boolean().optional().describe('true: the whole workspace, not only this user'),
      since: z.string().optional().describe('With by: 24h, 7d, 2w or a date. Default: 30d'), until: z.string().optional(),
      limit: z.number().int().min(1).max(200).optional().describe('With by: "call". Default 50'), offset: z.number().int().min(0).optional().describe('With by: "call": go on after this many'),
    }),
    execute: usage,
  },
}
