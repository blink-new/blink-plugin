import { z } from 'zod'
import { appRequest, forgetDataSpace } from '../lib/api.js'

// The words are the console's (developers.blink.new/data-spaces): create, connect, disconnect, rename, delete.

const dataSpaceId = z.string().describe("The data space's id, from blink_data_space_list")
const workspaceId = z.string().optional().describe('Workspace id. Not needed with a workspace key, which belongs to one workspace')
const name = z.string().min(1).describe('Name, kept as typed')

interface ChangeReply { dataSpace: { id: string; name: string; apps?: unknown[] }; linked: boolean }

/** The workspace named, else the only one there is. */
async function workspaceFor(workspaceId?: string): Promise<string> {
  if (workspaceId) return workspaceId
  const all = await appRequest('/api/workspaces') as Array<{ id: string; name: string }>
  if (all.length === 1) return all[0].id
  throw new Error(`Say which workspace with workspaceId. Yours: ${all.map((w) => `${w.name} (${w.id})`).join(', ') || 'none'}.`)
}
const spacesOf = (id: string) => `/api/workspaces/${encodeURIComponent(id)}/data-spaces`
const spacePath = (id: string) => `/api/data-spaces/${encodeURIComponent(id)}`
const appPath = (projectId: string) => `/api/projects/${encodeURIComponent(projectId)}/data-space`

/** Connects or disconnects an app. What a tool looked up about it a moment ago is no longer true. */
async function change(projectId: string, body: { action: 'connect'; dataSpaceId: string } | { action: 'disconnect' }, note: string) {
  const { dataSpace, linked } = await appRequest(appPath(projectId), { body }) as ChangeReply
  forgetDataSpace(projectId)
  return {
    dataSpace, linked,
    next: `In the app's code, the Blink SDK's projectId is now '${dataSpace.id}', with that id's publishable key (blink_project_keys). ${note}`,
  }
}

export const dataSpaceTools = {
  blink_data_space_list: {
    description: "List the workspace's data spaces and the apps that use each. A data space holds a database, users, files and a backend, and apps in one workspace can share one.",
    inputSchema: z.object({ workspaceId }),
    execute: async (input: { workspaceId?: string }) => appRequest(spacesOf(await workspaceFor(input.workspaceId))),
  },
  blink_data_space_create: {
    description: 'Create an empty data space with its database ready, before there is any app. To give an app one, call blink_project_create with its id as dataSpaceId, or blink_data_space_connect for an app that exists.',
    inputSchema: z.object({ name, region: z.enum(['us', 'eu']).optional().describe('Where the database is. It cannot be moved later. Default: us'), workspaceId }),
    execute: async (input: { name: string; region?: 'us' | 'eu'; workspaceId?: string }) => {
      const body = { name: input.name, ...(input.region && { region: input.region }) }
      const { dataSpace } = await appRequest(spacesOf(await workspaceFor(input.workspaceId)), { body }) as { dataSpace: unknown }
      return dataSpace
    },
  },
  blink_data_space_connect: {
    description: "Connect an app to another data space, so it reads that database and signs in the same people. The app's own data is kept.",
    inputSchema: z.object({ projectId: z.string().describe('The app to connect'), dataSpaceId }),
    execute: async (input: { projectId: string; dataSpaceId: string }) =>
      change(input.projectId, { action: 'connect', dataSpaceId: input.dataSpaceId }, 'Publish the app again, and send a new build if it is in an app store. People sign in again.'),
  },
  blink_data_space_disconnect: {
    description: 'Disconnect an app from a shared data space. It goes back to its own data, and nothing in the shared data space is deleted.',
    inputSchema: z.object({ projectId: z.string().describe('The app to disconnect') }),
    execute: async ({ projectId }: { projectId: string }) =>
      change(projectId, { action: 'disconnect' }, 'Publish the app again so that it uses its own data.'),
  },
  blink_data_space_rename: {
    description: 'Rename a data space. Its id stays the same, so nothing in your code changes.',
    inputSchema: z.object({ dataSpaceId, name }),
    execute: async (input: { dataSpaceId: string; name: string }) => {
      await appRequest(spacePath(input.dataSpaceId), { method: 'PATCH', body: { name: input.name } })
      return { id: input.dataSpaceId, name: input.name }
    },
  },
  blink_data_space_delete: {
    description: "Delete a data space no app uses. Its keys stop working at once, and its backend and its database, with every row and account in it, are deleted within minutes and can't be restored. Files stay until support erases them. An app's own data space is deleted with the app.",
    inputSchema: z.object({ dataSpaceId, confirmName: z.string().describe("The data space's exact name, to confirm which one is deleted") }),
    execute: async (input: { dataSpaceId: string; confirmName: string }) => {
      const { dataSpace } = await appRequest(appPath(input.dataSpaceId)) as { dataSpace: { name: string } | null }
      if (dataSpace?.name !== input.confirmName) throw new Error(`Nothing was deleted: ${input.dataSpaceId} is called "${dataSpace?.name}". Pass that as confirmName if it is the one to delete.`)
      await appRequest(spacePath(input.dataSpaceId), { method: 'DELETE' })
      return { id: input.dataSpaceId, deleted: true }
    },
  },
}
