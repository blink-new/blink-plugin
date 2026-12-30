import { z } from 'zod'
import { projectResourcesRequest } from '../lib/api.js'
import { at } from '../shared/api-path.js'

export const storageTools = {
  blink_storage_list: {
    description: 'List files in project storage',
    inputSchema: z.object({ projectId: z.string(), prefix: z.string().optional() }),
    execute: async (input: { projectId: string; prefix?: string }) => {
      const params = new URLSearchParams()
      if (input.prefix) params.set('path', input.prefix)
      return projectResourcesRequest(input.projectId, (id) => at`/api/storage/${id}/list?${params}`)
    },
  },
  blink_storage_url: {
    description: 'Get a link to a storage file: permanent for a public file, 15 minutes for a private one',
    inputSchema: z.object({ projectId: z.string(), path: z.string() }),
    execute: async (input: { projectId: string; path: string }) =>
      projectResourcesRequest(
        input.projectId,
        (id) => at`/api/storage/${id}/public-url?path=${input.path}`,
      ),
  },
  blink_storage_delete: {
    description: 'Delete a file from storage',
    inputSchema: z.object({ projectId: z.string(), path: z.string() }),
    execute: async (input: { projectId: string; path: string }) =>
      projectResourcesRequest(input.projectId, (id) => at`/api/storage/${id}/remove`, {
        method: 'DELETE',
        body: { paths: [input.path] },
      }),
  },
}
