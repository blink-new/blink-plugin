import { z } from 'zod'
import { appRequest } from '../lib/api.js'
import { PRO_PLANS } from '../lib/plans.js'
import { at, FreeName } from '../shared/api-path.js'

function queuePath(pid: string, path: string) {
  return at`/api/project/${pid}/queue/` + path
}

/** The queue reads anything else ("5 minutes", "500ms") as another length or as none at all. */
const duration = z.string().regex(/^(\d+[smhd])+$/, 'Write a duration like 30s, 5m, 1h or 1h30m')
const retries = z.number().int().min(0).optional().default(3).describe('Attempts after the first one fails')

export const queueTools = {
  blink_queue_enqueue: {
    description: `Enqueue a background task. It is delivered to POST /api/queue of the deployed Blink backend. Needs ${PRO_PLANS}.`,
    inputSchema: z.object({
      projectId: z.string(),
      taskName: z.string(),
      payload: z.record(z.string(), z.unknown()).optional(),
      queue: z.string().optional().describe('Named queue for FIFO ordering'),
      delay: duration.optional().describe('Wait before the first attempt (e.g. 30s, 5m)'),
      retries,
      timeout: duration.optional().describe('How long one attempt may run (e.g. 60s; default 30s)'),
    }),
    // The server reads queue, delay, retries and timeout only from `options`, as the SDK sends them.
    execute: async (input: { projectId: string; taskName: string; payload?: Record<string, unknown>; queue?: string; delay?: string; retries?: number; timeout?: string }) => {
      const { projectId, taskName, payload = {}, ...options } = input
      return appRequest(queuePath(projectId, 'enqueue'), { body: { taskName, payload, options } })
    },
  },
  blink_queue_schedule: {
    description: `Create or update a cron schedule. Each run is delivered to POST /api/queue of the deployed Blink backend, with the name as taskName. Needs ${PRO_PLANS}.`,
    inputSchema: z.object({
      projectId: z.string(),
      name: z.string(),
      cron: z.string().describe('Cron expression (e.g. "0 9 * * *")'),
      payload: z.record(z.string(), z.unknown()).optional(),
      timezone: z.string().optional().default('UTC').describe('e.g. America/New_York'),
      retries,
    }),
    execute: async (input: { projectId: string; name: string; cron: string; payload?: Record<string, unknown>; timezone?: string; retries?: number }) => {
      const { projectId, name, cron, payload = {}, ...options } = input
      return appRequest(queuePath(projectId, 'schedule'), { body: { name, cron, payload, options } })
    },
  },
  blink_queue_list: {
    description: 'List tasks with optional status/queue filter',
    inputSchema: z.object({
      projectId: z.string(),
      status: z.string().optional().describe('pending, completed, failed, dead'),
      queue: z.string().optional(),
      limit: z.number().optional().default(20),
    }),
    execute: async (input: { projectId: string; status?: string; queue?: string; limit?: number }) => {
      const params = new URLSearchParams()
      if (input.status) params.set('status', input.status)
      if (input.queue) params.set('queue', input.queue)
      if (input.limit) params.set('limit', String(input.limit))
      return appRequest(queuePath(input.projectId, `tasks?${params}`))
    },
  },
  blink_queue_stats: {
    description: 'Get queue statistics — pending, completed, failed, dead, schedules',
    inputSchema: z.object({ projectId: z.string() }),
    execute: async ({ projectId }: { projectId: string }) =>
      appRequest(queuePath(projectId, 'stats')),
  },
  blink_queue_cancel: {
    description: 'Cancel a pending task',
    inputSchema: z.object({ projectId: z.string(), taskId: z.string() }),
    execute: async (input: { projectId: string; taskId: string }) =>
      appRequest(queuePath(input.projectId, at`tasks/${input.taskId}`), { method: 'DELETE' }),
  },
  blink_queue_schedules: {
    description: 'List all cron schedules',
    inputSchema: z.object({ projectId: z.string() }),
    execute: async ({ projectId }: { projectId: string }) =>
      appRequest(queuePath(projectId, 'schedules')),
  },
  blink_queue_dlq: {
    description: 'List dead letter queue (failed tasks that exhausted retries)',
    inputSchema: z.object({ projectId: z.string() }),
    execute: async ({ projectId }: { projectId: string }) =>
      appRequest(queuePath(projectId, 'dlq')),
  },
  blink_queue_get: {
    description: 'Get details of a specific task',
    inputSchema: z.object({ projectId: z.string(), taskId: z.string() }),
    execute: async (input: { projectId: string; taskId: string }) =>
      appRequest(queuePath(input.projectId, at`tasks/${input.taskId}`)),
  },
  blink_queue_create_queue: {
    description: 'Create a named queue with optional parallelism',
    inputSchema: z.object({
      projectId: z.string(),
      name: z.string(),
      parallelism: z.number().optional().describe('Max concurrent tasks'),
    }),
    execute: async (input: { projectId: string; name: string; parallelism?: number }) =>
      appRequest(queuePath(input.projectId, 'queues'), { body: { name: input.name, parallelism: input.parallelism } }),
  },
  blink_queue_list_queues: {
    description: 'List all named queues',
    inputSchema: z.object({ projectId: z.string() }),
    execute: async ({ projectId }: { projectId: string }) =>
      appRequest(queuePath(projectId, 'queues')),
  },
  blink_queue_delete_queue: {
    description: 'Delete a named queue',
    inputSchema: z.object({ projectId: z.string(), name: z.string() }),
    execute: async (input: { projectId: string; name: string }) =>
      appRequest(queuePath(input.projectId, at`queues/${new FreeName(input.name)}`), { method: 'DELETE' }),
  },
  blink_queue_schedule_pause: {
    description: 'Pause a cron schedule',
    inputSchema: z.object({ projectId: z.string(), name: z.string() }),
    execute: async (input: { projectId: string; name: string }) =>
      appRequest(queuePath(input.projectId, at`schedules/${new FreeName(input.name)}/pause`), { method: 'POST', body: {} }),
  },
  blink_queue_schedule_resume: {
    description: 'Resume a paused cron schedule',
    inputSchema: z.object({ projectId: z.string(), name: z.string() }),
    execute: async (input: { projectId: string; name: string }) =>
      appRequest(queuePath(input.projectId, at`schedules/${new FreeName(input.name)}/resume`), { method: 'POST', body: {} }),
  },
  blink_queue_schedule_delete: {
    description: 'Delete a cron schedule',
    inputSchema: z.object({ projectId: z.string(), name: z.string() }),
    execute: async (input: { projectId: string; name: string }) =>
      appRequest(queuePath(input.projectId, at`schedules/${new FreeName(input.name)}`), { method: 'DELETE' }),
  },
  blink_queue_dlq_retry: {
    description: 'Retry a dead letter queue task',
    inputSchema: z.object({ projectId: z.string(), taskId: z.string() }),
    execute: async (input: { projectId: string; taskId: string }) =>
      appRequest(queuePath(input.projectId, at`dlq/${input.taskId}/retry`), { method: 'POST', body: {} }),
  },
}
