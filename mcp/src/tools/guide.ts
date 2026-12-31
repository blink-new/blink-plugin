import { z } from 'zod'
import { appRequest } from '../lib/api.js'
import { guideFor } from '../lib/guides.js'

export const guideTools = {
  blink_guide: {
    description: 'Read this before you use Blink Cloud or write code for it. Without a topic: how to connect, which key goes where, errors, steps that need a person, and the list of topics. With a topic (database, auth, storage, ai, backend, queue, deploy, domains, realtime, rag, connectors, notifications, ...): the right SDK calls, tools and commands, with the usual mistakes.',
    inputSchema: z.strictObject({
      topic: z.string().optional().describe('One topic, for example "database". Leave it out to start'),
      ref: z.string().optional().describe('A longer part that a guide names, for example "data-spaces"'),
    }),
    execute: async ({ topic, ref }: { topic?: string; ref?: string }) => guideFor(topic, ref),
  },
  blink_submit_feedback: {
    description: 'Report a Blink problem to the Blink team: an error you could not get past, a wrong or missing hint, a gap in the guides, or something that is missing. A person reads it. No passwords, no keys, no data of the app’s users.',
    inputSchema: z.strictObject({
      message: z.string().min(10).max(2000).describe('What happened, what you tried, and what you expected'),
      requestId: z.string().optional().describe('request_id of the error, if any'), errorCode: z.string().optional().describe('code of the error, if any'),
      toolName: z.string().optional().describe('The tool that failed, if any'), projectId: z.string().optional(),
    }),
    execute: async ({ message, requestId, errorCode, toolName, projectId }: { message: string; requestId?: string; errorCode?: string; toolName?: string; projectId?: string }) =>
      appRequest('/api/v1/feedback', { body: { message, ...(requestId && { request_id: requestId }), ...(errorCode && { error_code: errorCode }), ...(toolName && { tool_name: toolName }), ...(projectId && { project_id: projectId }) } }),
  },
}
