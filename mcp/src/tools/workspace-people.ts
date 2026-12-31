import { z } from 'zod'
import { ApiError, appRequest } from '../lib/api.js'
import { confirmed, confirmInput } from '../lib/confirm.js'
import { imageForm } from '../lib/image.js'
import { workspaceIdFor, workspacePath } from '../lib/workspace.js'
import { at } from '../shared/api-path.js'

const workspaceId = z.string().optional().describe("Default: the key's own workspace")
const role = z.enum(['admin', 'member', 'viewer'])
const confirmName = z.string().optional().describe("The workspace's name. Send it only after the user agreed to exactly this: it can't be undone")
const NEEDS_ADMIN = 'Needs a key with the permission admin.'

export const workspacePeopleTools = {
  blink_workspace_members: {
    description: 'List the people of the workspace with their roles, and the open invitations when you may see them',
    inputSchema: z.strictObject({ workspaceId }),
    execute: async (input: { workspaceId?: string }) => {
      const id = await workspaceIdFor(input.workspaceId)
      const members = await appRequest(workspacePath(id, '/members'))
      // Owners and admins see these; for anybody else the members are the whole answer.
      const open = await appRequest(workspacePath(id, '/invites')).catch((error) => { if (error instanceof ApiError && error.status === 403) return undefined; throw error })
      return { members, ...(open !== undefined && { open_invitations: open }) }
    },
  },
  blink_workspace_invite: {
    description: 'Invite people to the workspace by email. Only the owner can invite admins. Limited each day: 5 on Free, 200 on a paid plan.',
    inputSchema: z.strictObject({ workspaceId, email: z.string().optional(), emails: z.array(z.string()).max(50).optional().describe('Several at once'), role }),
    execute: async (input: { workspaceId?: string; email?: string; emails?: string[]; role: string }) => {
      const emails = [...(input.email ? [input.email] : []), ...(input.emails ?? [])]
      if (!emails.length) throw new Error('Name at least one email address. Nothing was sent.')
      return appRequest(workspacePath(await workspaceIdFor(input.workspaceId), '/invites'), { method: 'POST', body: { emails, role: input.role } })
    },
  },
  blink_workspace_invitation: {
    description: `Send an open invitation again (the link in the first email stops working) or cancel it. ${NEEDS_ADMIN}`,
    inputSchema: z.strictObject({ workspaceId, invitationId: z.string().describe('From open_invitations of blink_workspace_members'), action: z.enum(['resend', 'cancel']) }),
    execute: async (input: { workspaceId?: string; invitationId: string; action: string }) => {
      const here = workspacePath(await workspaceIdFor(input.workspaceId), at`/invites/${input.invitationId}`)
      if (input.action === 'cancel') return appRequest(here, { method: 'DELETE' })
      if (input.action === 'resend') return appRequest(`${here}/resend`, { method: 'POST' })
      throw new Error('action is resend or cancel. Nothing was changed.')
    },
  },
  blink_workspace_invite_link: {
    description: `The link that lets anybody who has it join the workspace: show it, set (turn it on with a role), renew (the old link stops working) or turn it off. Never put it into code or a public page. ${NEEDS_ADMIN}`,
    inputSchema: z.strictObject({ workspaceId, action: z.enum(['show', 'set', 'renew', 'off']).default('show'), role: role.optional().describe('For set: what the link gives. Default viewer') }),
    execute: async (input: { workspaceId?: string; action: string; role?: string }) => {
      const here = workspacePath(await workspaceIdFor(input.workspaceId), '/invite-link')
      if (input.action === 'show') return appRequest(here)
      if (input.action === 'off') return appRequest(here, { method: 'DELETE' })
      if (input.action === 'renew') return appRequest(`${here}/regenerate`, { method: 'POST' })
      return appRequest(here, { method: 'POST', body: { default_role: input.role ?? 'viewer' } })
    },
  },
  blink_workspace_member_change: {
    description: `Change what a member may do (admin, member, viewer; only the owner can) or remove them (confirm). Removing somebody ends their API keys here. ${NEEDS_ADMIN}`,
    inputSchema: z.strictObject({ workspaceId, userId: z.string(), change: z.enum(['admin', 'member', 'viewer', 'remove']), ...confirmInput }),
    execute: async (input: { workspaceId?: string; userId: string; change: string; confirm?: boolean }) => {
      const remove = input.change === 'remove'
      if (remove) confirmed(`${input.userId} loses the workspace. Their API keys there end, and their projects there go to its owner.`, input)
      const here = workspacePath(await workspaceIdFor(input.workspaceId), at`/members/${input.userId}`)
      return remove ? appRequest(here, { method: 'DELETE' }) : appRequest(here, { method: 'PATCH', body: { role: input.change } })
    },
  },
  blink_workspace_update: {
    description: `Rename the workspace, change its short name (slug) or its logo. ${NEEDS_ADMIN}`,
    inputSchema: z.strictObject({ workspaceId, name: z.string().optional(), slug: z.string().optional(), logoFile: z.string().optional().describe('Path of a PNG, JPEG or WebP in the project, or "none" to remove the logo') }),
    execute: async (input: { workspaceId?: string; name?: string; slug?: string; logoFile?: string }) => {
      const { name, slug, logoFile } = input
      if (name === undefined && slug === undefined && logoFile === undefined) throw new Error('Name what to change: name, slug or logoFile. Nothing was changed.')
      const formData = logoFile && logoFile !== 'none' ? await imageForm(logoFile, ['image/png', 'image/jpeg', 'image/webp']) : undefined
      const id = await workspaceIdFor(input.workspaceId)
      const changed = name !== undefined || slug !== undefined ? await appRequest(workspacePath(id), { method: 'PATCH', body: { name, slug } }) as object : { id }
      if (logoFile === undefined) return changed
      const reply = await appRequest(workspacePath(id, '/logo'), { method: formData ? 'POST' : 'DELETE', form: formData }) as { logo_url?: string }
      return { ...changed, logo_url: reply.logo_url ?? null }
    },
  },
  blink_workspace_hand_over: {
    description: "Make another member the owner of the workspace, with its plan, projects and domains. The owner before stays as an admin and can't take it back. The owner has to agree on one page: the answer carries the link.",
    inputSchema: z.strictObject({ workspaceId, userId: z.string() }),
    execute: async (input: { workspaceId?: string; userId: string }) =>
      appRequest(workspacePath(await workspaceIdFor(input.workspaceId), '/transfer-ownership'), { method: 'POST', body: { new_owner_id: input.userId } }),
  },
  blink_workspace_leave: {
    description: `Leave the workspace this key belongs to. The key ends with it. ${NEEDS_ADMIN}`,
    inputSchema: z.strictObject({ workspaceId, ...confirmInput }),
    execute: async (input: { workspaceId?: string; confirm?: boolean }) => {
      confirmed('The user leaves this workspace. Their projects there go to its owner, and their API keys there end, this one too.', input)
      return appRequest(workspacePath(await workspaceIdFor(input.workspaceId), '/leave'), { method: 'POST' })
    },
  },
  blink_workspace_delete: {
    description: `Delete the workspace for good, with its API keys, agents and settings. Its projects have to be gone first. ${NEEDS_ADMIN}`,
    inputSchema: z.strictObject({ workspaceId, confirmName }),
    execute: async (input: { workspaceId?: string; confirmName?: string }) =>
      appRequest(workspacePath(await workspaceIdFor(input.workspaceId), input.confirmName ? at`?confirm_name=${input.confirmName}` : ''), { method: 'DELETE' }),
  },
}
