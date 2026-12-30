import { z } from 'zod'
import { appRequest } from '../lib/api.js'
import { at } from '../shared/api-path.js'

export const versionTools = {
  blink_versions_list: {
    description: 'List the versions saved in the Blink builder. These are not site deployments: list those with `blink deployments`.',
    inputSchema: z.object({ projectId: z.string() }),
    execute: async ({ projectId }: { projectId: string }) =>
      appRequest(at`/api/versions?projectId=${projectId}`),
  },
  blink_versions_save: {
    description: 'Save a version of the files in the Blink builder',
    inputSchema: z.object({ projectId: z.string(), description: z.string() }),
    execute: async (input: { projectId: string; description: string }) =>
      appRequest('/api/save-version', { body: { projectId: input.projectId, description: input.description } }),
  },
  blink_versions_restore: {
    description: "Put the Blink builder's files back to a saved version. It never changes the live site. To put an earlier `blink deploy --prod` live again, run `blink rollback`.",
    inputSchema: z.object({ projectId: z.string(), versionId: z.string() }),
    execute: async (input: { projectId: string; versionId: string }) =>
      appRequest('/api/versions/restore', { body: { projectId: input.projectId, identifier: input.versionId } }),
  },
}
