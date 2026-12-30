import { z } from 'zod'
import { askWhetherDone } from '../lib/person.js'

export const accountTools = {
  blink_needs_person_status: {
    description: 'Whether the user has finished the step another tool asked for with needs_person. Show them the link first, then call this. It can wait up to 50 seconds for them.',
    inputSchema: z.object({
      id: z.string().describe('needs_person.id'),
      waitSeconds: z.number().min(0).max(50).optional().describe('How long to wait for the user before answering'),
    }),
    execute: async ({ id, waitSeconds }: { id: string; waitSeconds?: number }) => askWhetherDone(id, waitSeconds),
  },
}
