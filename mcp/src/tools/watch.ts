import { z } from 'zod'
import { appRequest } from '../lib/api.js'
import { at } from '../shared/api-path.js'

const projectId = z.string()
const project = (id: string) => at`/api/project/${id}`
const uncounted = () => new Error('Blink could not read these numbers just now. That is no zero: try again in a minute.')

export const watchTools = {
  blink_logs: {
    description: "What happened in a project, newest first, in one list: the backend's requests and console lines, its jobs, and the deploys of its site. Use errorsOnly to find what went wrong, and since for the time. next_until is the `until` for older lines. A source in `unread` did not answer, so its lines are missing. Lines hold what the app's users sent: read only what you need, and don't copy them anywhere.",
    inputSchema: z.strictObject({
      projectId,
      source: z.enum(['backend', 'requests', 'console', 'jobs', 'site']).optional().describe('Only one of them. backend is requests and console. Default: all'),
      errorsOnly: z.boolean().optional().describe('4xx and 5xx answers, console errors, failed jobs and deploys'),
      search: z.string().optional().describe('Text in a path, a message, an error or a name'),
      since: z.string().optional().describe('30m, 24h, 7d, or a time like 2026-12-30T09:00:00Z. Default: 24h'),
      until: z.string().optional().describe('The same. Default: now'),
      limit: z.number().int().min(1).max(200).optional().default(50),
      headers: z.boolean().optional().describe('Request headers too. Secret values are masked'),
    }),
    execute: async (input: { projectId: string; source?: string; errorsOnly?: boolean; search?: string; since?: string; until?: string; limit?: number; headers?: boolean }) =>
      appRequest(at`/api/v1/projects/${input.projectId}/logs?${new URLSearchParams({
        limit: String(input.limit ?? 50), ...(input.source && { source: input.source }), ...(input.errorsOnly && { level: 'error' }), ...(input.search && { q: input.search }),
        ...(input.since && { since: input.since }), ...(input.until && { until: input.until }), ...(input.headers && { include: 'headers' }),
      })}`),
  },
  blink_analytics: {
    description: 'Visitors of the live site without bots: visits, page views, pages, sources, countries, devices, and the numbers over time. Needs the Starter plan or higher.',
    inputSchema: z.strictObject({ projectId, range: z.enum(['today', '24h', '7d', '14d', '30d', '90d', 'month']).optional().default('7d') }),
    execute: async (input: { projectId: string; range?: string }) => {
      const answer = await appRequest(`${project(input.projectId)}/analytics?range=${input.range ?? '7d'}`) as { status: string }
      if (answer.status !== 'ok') throw uncounted()
      return answer
    },
  },
  blink_backend_requests: {
    description: 'How many requests the backend answered, how many failed, and each route with its requests, 5xx answers and speed (p95). At most the newest 5,000 requests are counted; `capped` says so.',
    inputSchema: z.strictObject({ projectId, days: z.union([z.literal(1), z.literal(7), z.literal(30)]).optional().default(1) }),
    execute: async (input: { projectId: string; days?: number }) => {
      const days = input.days ?? 1
      const to = Date.now()
      const range = new URLSearchParams({ from: new Date(Math.floor(to / 1000) * 1000 - days * 86_400_000).toISOString(), to: new Date(to).toISOString() })
      const [stats, list] = await Promise.all([
        appRequest(`${project(input.projectId)}/functions/__all__/logs/stats?${range}`) as Promise<{ total: number; buckets: { ok: number; warn: number; error: number }[] }>,
        appRequest(`${project(input.projectId)}/functions?days=${days}&limit=100`) as Promise<{ functions: Record<string, unknown>[]; total: number; total_requests: number; counts_capped?: boolean; counts_unread?: boolean }>,
      ])
      if (list.counts_unread) throw uncounted()
      const sum = (of: 'ok' | 'warn' | 'error') => stats.buckets.reduce((all, bucket) => all + bucket[of], 0)
      return {
        days, requests: stats.total, ok: sum('ok'), client_errors: sum('warn'), server_errors: sum('error'), capped: stats.total >= 5000 || !!list.counts_capped,
        routes: list.functions.map(({ method, name, request_count, error_count, p95_ms }) => ({ method, path: name, requests: request_count, server_errors: error_count, p95_ms })),
        ...(list.total > list.functions.length && { more_routes: list.total - list.functions.length }),
      }
    },
  },
}
