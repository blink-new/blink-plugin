import { z } from 'zod'
import { appRequest } from '../lib/api.js'
import { confirmed, confirmInput } from '../lib/confirm.js'
import { at } from '../shared/api-path.js'

const projectPath = (id: string, rest: string) => at`/api/projects/${id}` + rest
const page = (limit?: number, cursor?: string) => `${limit ? `&limit=${limit}` : ''}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`

/** People invited to one project by name. The members of its workspace come in through the workspace. */
export const projectTeamTools = {
  blink_project_team_list: {
    description: 'Who was invited to one project by name, its owner first, and the open invitations. Members of the workspace are not listed: use blink_workspace_members.',
    inputSchema: z.strictObject({ projectId: z.string(), limit: z.number().int().min(1).max(100).optional(), cursor: z.string().optional().describe('next_cursor of the page before') }),
    execute: async ({ projectId, limit, cursor }: { projectId: string; limit?: number; cursor?: string }) => {
      const [team, open] = await Promise.all([
        appRequest(projectPath(projectId, `/users?who=team${page(limit, cursor)}`)) as Promise<object>,
        cursor ? undefined : appRequest(projectPath(projectId, '/invites?limit=100')) as Promise<{ invites: unknown[] }>,
      ])
      return { ...team, ...(open && { open_invitations: open.invites }) }
    },
  },
  blink_project_team_invite: {
    description: 'Invite people to one project by email. admin: may change the project and spends its credits. user: only gets a link to the app. Needs a key with the permission admin.',
    inputSchema: z.strictObject({ projectId: z.string(), emails: z.array(z.string()).min(1).max(50), role: z.enum(['admin', 'user']) }),
    execute: async ({ projectId, emails, role }: { projectId: string; emails: string[]; role: string }) => appRequest(projectPath(projectId, '/invites'), { method: 'POST', body: { emails, role } }),
  },
  blink_project_team_change: {
    description: "Change one person's role in a project, take them out (confirm), or cancel an open invitation. Needs a key with the permission admin.",
    inputSchema: z.strictObject({
      projectId: z.string(),
      change: z.enum(['make_admin', 'make_user', 'remove', 'cancel_invitation']),
      id: z.string().describe("The person's id, or the invitation's id for cancel_invitation"),
      ...confirmInput,
    }),
    execute: async ({ projectId, change, id, confirm }: { projectId: string; change: string; id: string; confirm?: boolean }) => {
      if (change === 'cancel_invitation') return appRequest(projectPath(projectId, at`/invites/${id}`), { method: 'DELETE' })
      const person = projectPath(projectId, at`/users/${id}`)
      if (change !== 'remove') return appRequest(person, { method: 'PUT', body: { role: change === 'make_admin' ? 'admin' : 'user' } })
      confirmed(`${id} loses the project ${projectId}.`, { confirm })
      return appRequest(person, { method: 'DELETE' })
    },
  },
}
