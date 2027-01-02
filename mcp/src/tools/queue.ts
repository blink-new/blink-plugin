import { z } from 'zod'
import { appRequest } from '../lib/api.js'
import { confirmed, confirmInput } from '../lib/confirm.js'
import { PRO_PLANS, withPlanName } from '../lib/plans.js'
import { askUntil, waitInput } from '../lib/wait-until.js'
import { at, FreeName } from '../shared/api-path.js'

function queuePath(pid: string, path: string) {
  return at`/api/project/${pid}/queue/` + path
}

/** The queue reads anything else ("5 minutes", "500ms") as another length or as none at all. */
const duration = z.string().regex(/^(\d+[smhd])+$/, 'Write a duration like 30s, 5m, 1h or 1h30m')
const page = { limit: z.number().int().min(1).max(200).optional().default(20), offset: z.number().int().min(0).optional().describe('Skip this many, for the next page') }

interface Task { task_name: string; status: string; queue?: string | null; payload?: string | null; max_retries?: number | null }
async function loadTask(projectId: string, taskId: string): Promise<Task> {
  const answer = await appRequest(queuePath(projectId, at`tasks/${taskId}`)) as Task & { task?: Task }
  return answer.task ?? answer
}
/** A payload is stored as JSON text. */
function payloadOf(text: string | null | undefined): unknown {
  try { return text ? JSON.parse(text) : {} } catch { return {} }
}

/** Deletes only what had failed when it was counted: a task that fails while the user thinks about it is kept. */
async function deleteAllDead(projectId: string, input: { confirm?: boolean; failedUntil?: string }) {
  const { dead = 0, last_dead_at: last } = await appRequest(queuePath(projectId, 'stats')) as { dead?: number; last_dead_at?: string | null }
  if (!dead) return { deleted: 0 }
  confirmed(`This deletes ${dead} dead ${dead === 1 ? 'task' : 'tasks'} with their payloads, so they can't be tried again. Go on with failedUntil: "${last}".`, input)
  if (!input.failedUntil) throw new Error('confirm: true needs failedUntil, from the answer that said how many there are. Nothing was deleted.')
  const { count } = await appRequest(queuePath(projectId, `dlq?${new URLSearchParams({ through: input.failedUntil })}`), { method: 'DELETE' }) as { count?: number }
  return { deleted: count ?? 0 }
}

const retries = z.number().int().min(0).optional().default(3).describe('Attempts after the first one fails')

export const queueTools = {
  blink_queue_enqueue: {
    description: `Enqueue a background task. It is delivered to POST /api/queue of the deployed Blink backend. Needs ${PRO_PLANS}.`,
    inputSchema: z.strictObject({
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
    description: `Create a cron schedule, or replace the one with this name: send its payload again, or it becomes empty. Each run is delivered to POST /api/queue of the deployed Blink backend, with the name as taskName. Needs ${PRO_PLANS}.`,
    inputSchema: z.strictObject({
      projectId: z.string(),
      name: z.string(),
      cron: z.string().describe('Cron expression (e.g. "0 9 * * *")'),
      payload: z.record(z.string(), z.unknown()).optional(),
      timezone: z.string().optional().default('UTC').describe('e.g. America/New_York'),
      retries,
      keepPaused: z.boolean().optional().describe('Change a paused one without starting it'),
    }),
    execute: async (input: { projectId: string; name: string; cron: string; payload?: Record<string, unknown>; timezone?: string; retries?: number; keepPaused?: boolean }) => {
      const { projectId, name, cron, payload = {}, ...options } = input
      return appRequest(queuePath(projectId, 'schedule'), { body: { name, cron, payload, options } })
    },
  },
  blink_queue_list: {
    description: 'List tasks, newest first',
    inputSchema: z.strictObject({
      projectId: z.string(),
      status: z.string().optional().describe('pending, completed, failed, dead'),
      queue: z.string().optional(),
      task: z.string().optional().describe('Only this task or schedule'),
      scheduled: z.boolean().optional().describe('Also the runs of schedules that succeeded'),
      ...page,
    }),
    execute: async (input: { projectId: string; status?: string; queue?: string; task?: string; scheduled?: boolean; limit?: number; offset?: number }) => {
      const params = new URLSearchParams()
      if (input.status) params.set('status', input.status)
      if (input.queue) params.set('queue', input.queue)
      if (input.task) params.set('task', input.task)
      if (input.scheduled) params.set('scheduled', '1')
      if (input.limit) params.set('limit', String(input.limit))
      if (input.offset) params.set('offset', String(input.offset))
      return appRequest(queuePath(input.projectId, `tasks?${params}`))
    },
  },
  blink_queue_stats: {
    description: 'Get queue statistics — pending, completed, failed, dead, schedules',
    inputSchema: z.strictObject({ projectId: z.string() }),
    execute: async ({ projectId }: { projectId: string }) => {
      const stats = await appRequest(queuePath(projectId, 'stats')) as { tier?: string }
      return withPlanName(stats, stats.tier)
    },
  },
  blink_queue_cancel: {
    description: 'Cancel a pending task',
    inputSchema: z.strictObject({ projectId: z.string(), taskId: z.string() }),
    execute: async (input: { projectId: string; taskId: string }) =>
      appRequest(queuePath(input.projectId, at`tasks/${input.taskId}`), { method: 'DELETE' }),
  },
  blink_queue_schedules: {
    description: 'List all cron schedules',
    inputSchema: z.strictObject({ projectId: z.string() }),
    execute: async ({ projectId }: { projectId: string }) =>
      appRequest(queuePath(projectId, 'schedules')),
  },
  blink_queue_dlq: {
    description: 'List dead letter queue (failed tasks that exhausted retries)',
    inputSchema: z.strictObject({ projectId: z.string(), limit: z.number().int().min(1).max(500).optional().default(100), offset: page.offset }),
    execute: async (input: { projectId: string; limit?: number; offset?: number }) =>
      appRequest(queuePath(input.projectId, `dlq?limit=${input.limit ?? 100}&offset=${input.offset ?? 0}`)),
  },
  blink_queue_dlq_delete: {
    description: "Delete one dead task, or with all: true every one there is. They can't be tried again.",
    inputSchema: z.strictObject({ projectId: z.string(), taskId: z.string().optional(), all: z.boolean().optional(), failedUntil: z.string().optional().describe('For all, from the first answer. Tasks that failed later are kept'), ...confirmInput }),
    execute: async (input: { projectId: string; taskId?: string; all?: boolean; failedUntil?: string; confirm?: boolean }) => {
      if (!!input.taskId === !!input.all) throw new Error('Name one task in taskId, or say all: true.')
      if (!input.taskId) return deleteAllDead(input.projectId, input)
      confirmed(`This deletes ${input.taskId} with its payload, so it can't be tried again.`, input)
      await appRequest(queuePath(input.projectId, at`dlq/${input.taskId}`), { method: 'DELETE' })
      return { deleted: 1, taskId: input.taskId }
    },
  },
  blink_queue_get: {
    description: 'Get details of a specific task',
    inputSchema: z.strictObject({ projectId: z.string(), taskId: z.string(), ...waitInput('it is done or has failed') }),
    execute: async (input: { projectId: string; taskId: string; waitSeconds?: number }) =>
      askUntil(() => loadTask(input.projectId, input.taskId), (task) => task.status !== 'pending', input.waitSeconds, 3_000),
  },
  blink_queue_rerun: {
    description: 'Run a task that is over again, as a new one with the same payload. A dead one can also go on where it was: blink_queue_dlq_retry.',
    inputSchema: z.strictObject({ projectId: z.string(), taskId: z.string() }),
    execute: async ({ projectId, taskId }: { projectId: string; taskId: string }) => {
      const task = await loadTask(projectId, taskId)
      // A run of a schedule goes to the usual queue: `cron` is not one that anybody can send to.
      const named = task.queue && !['default', 'cron'].includes(task.queue) ? { queue: task.queue } : {}
      return appRequest(queuePath(projectId, 'enqueue'), { body: { taskName: task.task_name, payload: payloadOf(task.payload), options: { retries: task.max_retries ?? 3, ...named } } })
    },
  },
  blink_queue_schedule_run: {
    description: 'Run a cron schedule once now, besides its times',
    inputSchema: z.strictObject({ projectId: z.string(), name: z.string() }),
    execute: async ({ projectId, name }: { projectId: string; name: string }) => {
      const { schedules } = await appRequest(queuePath(projectId, 'schedules')) as { schedules?: { name: string; task_name?: string; payload?: string | null }[] }
      const schedule = schedules?.find((one) => one.name === name)
      if (!schedule) throw new Error(`There is no schedule "${name}". blink_queue_schedules lists them.`)
      return appRequest(queuePath(projectId, 'enqueue'), { body: { taskName: schedule.task_name ?? name, payload: payloadOf(schedule.payload), options: { retries: 0 } } })
    },
  },
  blink_queue_create_queue: {
    description: 'Create a named queue with optional parallelism',
    inputSchema: z.strictObject({
      projectId: z.string(),
      name: z.string(),
      parallelism: z.number().optional().describe('Max concurrent tasks'),
    }),
    execute: async (input: { projectId: string; name: string; parallelism?: number }) =>
      appRequest(queuePath(input.projectId, 'queues'), { body: { name: input.name, parallelism: input.parallelism } }),
  },
  blink_queue_list_queues: {
    description: 'List all named queues',
    inputSchema: z.strictObject({ projectId: z.string() }),
    execute: async ({ projectId }: { projectId: string }) =>
      appRequest(queuePath(projectId, 'queues')),
  },
  blink_queue_delete_queue: {
    description: 'Delete a named queue, with the tasks that wait in it',
    inputSchema: z.strictObject({ projectId: z.string(), name: z.string(), ...confirmInput }),
    execute: async (input: { projectId: string; name: string; confirm?: boolean }) => {
      confirmed(`This deletes the queue "${input.name}" with the tasks that wait in it.`, input)
      return appRequest(queuePath(input.projectId, at`queues/${new FreeName(input.name)}`), { method: 'DELETE' })
    },
  },
  blink_queue_schedule_pause: {
    description: 'Pause a cron schedule',
    inputSchema: z.strictObject({ projectId: z.string(), name: z.string() }),
    execute: async (input: { projectId: string; name: string }) =>
      appRequest(queuePath(input.projectId, at`schedules/${new FreeName(input.name)}/pause`), { method: 'POST', body: {} }),
  },
  blink_queue_schedule_resume: {
    description: 'Resume a paused cron schedule',
    inputSchema: z.strictObject({ projectId: z.string(), name: z.string() }),
    execute: async (input: { projectId: string; name: string }) =>
      appRequest(queuePath(input.projectId, at`schedules/${new FreeName(input.name)}/resume`), { method: 'POST', body: {} }),
  },
  blink_queue_schedule_delete: {
    description: 'Delete a cron schedule and its payload. blink_queue_schedule_pause only stops it.',
    inputSchema: z.strictObject({ projectId: z.string(), name: z.string(), ...confirmInput }),
    execute: async (input: { projectId: string; name: string; confirm?: boolean }) => {
      confirmed(`This deletes the schedule "${input.name}" and its payload. To stop it for a while, pause it.`, input)
      return appRequest(queuePath(input.projectId, at`schedules/${new FreeName(input.name)}`), { method: 'DELETE' })
    },
  },
  blink_queue_dlq_retry: {
    description: 'Retry a dead letter queue task',
    inputSchema: z.strictObject({ projectId: z.string(), taskId: z.string() }),
    execute: async (input: { projectId: string; taskId: string }) =>
      appRequest(queuePath(input.projectId, at`dlq/${input.taskId}/retry`), { method: 'POST', body: {} }),
  },
}
