import { z } from 'zod'
import { projectResourcesRequest } from '../lib/api.js'
import { at } from '../shared/api-path.js'

export const ragTools = {
  blink_rag_search: {
    description: 'Search the knowledge base using semantic search',
    inputSchema: z.object({
      projectId: z.string(),
      collection: z.string().describe('Collection name, from blink_rag_collections'),
      query: z.string(),
      limit: z.number().min(1).max(50).optional().default(5),
      ai: z.boolean().optional().describe('Use AI to generate an answer from results'),
    }),
    execute: async (input: { projectId: string; collection: string; query: string; limit?: number; ai?: boolean }) => {
      const path = input.ai ? 'ai-search' : 'search'
      return projectResourcesRequest(input.projectId, (id) => at`/api/rag/${id}/${path}`, {
        body: { collection_name: input.collection, query: input.query, [input.ai ? 'max_context_chunks' : 'max_results']: input.limit ?? 5 },
      })
    },
  },
  blink_rag_collections: {
    description: 'List knowledge base collections',
    inputSchema: z.object({ projectId: z.string() }),
    execute: async ({ projectId }: { projectId: string }) =>
      projectResourcesRequest(projectId, (id) => at`/api/rag/${id}/collections`),
  },
}
