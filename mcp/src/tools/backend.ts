import { z } from 'zod'
import { appRequest } from '../lib/api.js'
import { PRO_PLANS, withPlanName } from '../lib/plans.js'
import { at } from '../shared/api-path.js'

export const backendTools = {
  blink_backend_deploy: {
    description: `Deploy the project's backend, a server in TypeScript written with Hono that Blink runs. Send all backend/*.ts files as source code: they replace the ones that run now. Needs ${PRO_PLANS}.`,
    inputSchema: z.strictObject({
      projectId: z.string(),
      files: z.array(z.strictObject({
        path: z.string().describe('File path (e.g. backend/index.ts)'),
        source_code: z.string().describe('Full file content'),
      })),
    }),
    execute: async (input: { projectId: string; files: { path: string; source_code: string }[] }) =>
      appRequest(at`/api/v1/projects/${input.projectId}/backend/deploy`, { body: { files: input.files } }),
  },
  blink_backend_status: {
    description: 'Check backend deployment status, tier, and request count.',
    inputSchema: z.strictObject({ projectId: z.string() }),
    execute: async ({ projectId }: { projectId: string }) => {
      const status = await appRequest(at`/api/v1/projects/${projectId}/backend/status`) as { tier?: string }
      return withPlanName(status, status.tier)
    },
  },
  blink_backend_logs: {
    description: 'Requests of the backend, or of one function. blink_logs has these and the console lines, jobs and deploys, with filters: use that one first.',
    inputSchema: z.strictObject({
      projectId: z.string(),
      slug: z.string().default('index'),
      minutes: z.number().default(30),
    }),
    execute: async (input: { projectId: string; slug: string; minutes: number }) => {
      const since = new Date(Date.now() - input.minutes * 60 * 1000).toISOString()
      return appRequest(at`/api/v1/projects/${input.projectId}/functions/${input.slug}/logs?since=${since}`)
    },
  },
}
