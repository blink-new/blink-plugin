import { z } from 'zod'
import { ApiError, appRequest } from '../lib/api.js'

export const projectTools = {
  blink_project_list: {
    description: 'List all projects in the workspace',
    inputSchema: z.object({}),
    execute: async () => appRequest('/api/v1/projects'),
  },
  blink_project_create: {
    description: 'Create an empty Blink project under exactly this name. No AI runs and no credits are spent.',
    inputSchema: z.object({
      name: z.string().describe('Project name, kept as typed'),
      dataSpaceId: z.string().optional().describe('A data space the project starts with, so it shares its tables, users and files. Default: its own, empty'),
    }),
    execute: async ({ name, dataSpaceId }: { name: string; dataSpaceId?: string }) => {
      try {
        const reply = await appRequest('/api/v1/projects', { body: { name, ...(dataSpaceId && { data_space_from: dataSpaceId }) } }) as { project?: unknown }
        return reply.project ?? reply
      } catch (error) {
        // Never the older /api/projects/create: it charges a credit and lets AI pick the name.
        if (error instanceof ApiError && (error.status === 405 || (error.status === 404 && !error.code))) throw new Error('This Blink server cannot create a project by name yet. Nothing was created.')
        throw error
      }
    },
  },
  blink_project_get: {
    description: 'Get project details by ID',
    inputSchema: z.object({ projectId: z.string() }),
    execute: async ({ projectId }: { projectId: string }) =>
      appRequest(`/api/v1/projects/${projectId}`),
  },
  blink_project_update: {
    description: 'Update project name or visibility (public/private)',
    inputSchema: z.object({
      projectId: z.string(),
      name: z.string().optional(),
      visibility: z.enum(['public', 'private']).optional(),
    }),
    execute: async (input: { projectId: string; name?: string; visibility?: string }) => {
      const body: Record<string, string> = {}
      if (input.name) body.name = input.name
      if (input.visibility) body.visibility = input.visibility
      return appRequest(`/api/projects/${input.projectId}`, { method: 'PATCH', body })
    },
  },
  blink_project_delete: {
    description: 'Delete a project (irreversible)',
    inputSchema: z.object({ projectId: z.string() }),
    execute: async ({ projectId }: { projectId: string }) =>
      appRequest(`/api/projects/${projectId}`, { method: 'DELETE' }),
  },
  blink_project_keys: {
    description: 'Get the publishable API key for a project (blnk_pk_...). Required to initialize the Blink SDK in your app. Call this after blink_project_create.',
    inputSchema: z.object({ projectId: z.string() }),
    execute: async ({ projectId }: { projectId: string }) =>
      appRequest(`/api/project/${projectId}/api-keys/reveal`, {
        method: 'POST',
        body: { type: 'publishable' },
      }),
  },
}
