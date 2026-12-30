import { z } from 'zod'
import { guideFor } from '../lib/guides.js'

export const guideTools = {
  blink_guide: {
    description: 'Read this before you use Blink Cloud or write code for it. Without a topic: how to connect, which key goes where, errors, steps that need a person, and the list of topics. With a topic (database, auth, storage, ai, backend, queue, deploy, domains, realtime, rag, connectors, notifications, ...): the right SDK calls, tools and commands, with the usual mistakes.',
    inputSchema: z.object({
      topic: z.string().optional().describe('One topic, for example "database". Leave it out to start'),
      ref: z.string().optional().describe('A longer part that a guide names, for example "data-spaces"'),
    }),
    execute: async ({ topic, ref }: { topic?: string; ref?: string }) => guideFor(topic, ref),
  },
}
