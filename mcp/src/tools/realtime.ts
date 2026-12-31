import { z } from 'zod'
import { projectResourcesRequest } from '../lib/api.js'
import { at } from '../shared/api-path.js'

const channel = z.string().describe('Channel name')

export const realtimeTools = {
  blink_realtime_publish: {
    description: 'Publish a realtime event to a channel (WebSocket pub/sub)',
    inputSchema: z.strictObject({
      projectId: z.string(),
      channel: z.string().describe('Channel name (e.g. "chat-room", "notifications")'),
      type: z.string().describe('Event type name (e.g. "message", "update", "alert")'),
      data: z.record(z.string(), z.unknown()).describe('Event payload (JSON)'),
    }),
    execute: async (input: { projectId: string; channel: string; type: string; data: Record<string, unknown> }) =>
      projectResourcesRequest(input.projectId, (id) => at`/api/realtime/${id}/publish`, {
        body: { channel: input.channel, type: input.type, data: input.data },
      }),
  },
  blink_realtime_presence: {
    description: "Who is in a realtime channel now, with the metadata the app gave each. These are the app's users: read only what you need.",
    inputSchema: z.strictObject({ projectId: z.string(), channel }),
    execute: async (input: { projectId: string; channel: string }) =>
      projectResourcesRequest(input.projectId, (id) => at`/api/realtime/${id}/presence?${new URLSearchParams({ channel: input.channel })}`),
  },
  blink_realtime_messages: {
    description: 'The messages a realtime channel still holds, oldest first. For the next page, give the id of the last one as `after`. They hold what the app\'s users wrote: read only what you need.',
    inputSchema: z.strictObject({
      projectId: z.string(), channel, limit: z.number().int().min(1).max(1000).optional().default(50),
      after: z.string().regex(/^\d+-\d+$/, 'The id of a message, such as 1767085200000-0').optional(),
    }),
    execute: async (input: { projectId: string; channel: string; limit?: number; after?: string }) => {
      const [ms, seq] = input.after?.split('-') ?? []
      const query = new URLSearchParams({ channel: input.channel, limit: String(input.limit ?? 50), ...(ms && { start: `${ms}-${BigInt(seq) + 1n}` }) })
      return projectResourcesRequest(input.projectId, (id) => at`/api/realtime/${id}/messages?${query}`)
    },
  },
}
