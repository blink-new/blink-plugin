import { z } from 'zod'
import { appRequest } from '../lib/api.js'
import { confirmed, confirmInput } from '../lib/confirm.js'
import { at } from '../shared/api-path.js'

/** The people who sign in to the user's app: their customers, so nobody is named until a call asks for it. */
const usersPath = (projectId: string, userId?: string) => at`/api/projects/${projectId}/users` + (userId === undefined ? '' : at`/${userId}`)
const NEEDS_ADMIN = 'Needs a key with the permission admin.'

export const userTools = {
  blink_users_list: {
    description: `List or search the people who sign in to an app, a page at a time. Names and emails are left out unless you name them in fields: ask only for what the task needs. ${NEEDS_ADMIN}`,
    inputSchema: z.strictObject({
      projectId: z.string(),
      search: z.string().optional().describe('Part of an id, a name or an email, among everybody'),
      fields: z.array(z.enum(['email', 'name', 'photo_url', 'status'])).optional().describe('What to say about each person besides id, blocked, first_seen and last_seen'),
      blocked: z.boolean().optional().describe('true: only blocked people. false: only the others'),
      sort: z.enum(['seen', 'joined']).optional().describe('seen: last seen first (default). joined: first come first; use it to read everybody'),
      limit: z.number().int().min(1).max(100).optional().describe('Default 20'),
      cursor: z.string().optional().describe('next_cursor of the page before'),
    }),
    execute: async ({ projectId, fields, ...query }: { projectId: string; fields?: string[]; [key: string]: unknown }) => {
      const params = new URLSearchParams({ who: 'app', ...(fields?.length && { fields: fields.join(',') }) })
      for (const [key, value] of Object.entries(query)) if (value !== undefined) params.set(key, String(value))
      return appRequest(`${usersPath(projectId)}?${params}`)
    },
  },
  blink_users_get: {
    description: `One person of an app: how they sign in, verified or not, last seen. Name, email, phone and profile only when named in fields. ${NEEDS_ADMIN}`,
    inputSchema: z.strictObject({ projectId: z.string(), userId: z.string(), fields: z.array(z.enum(['email', 'name', 'photo_url', 'phone', 'profile'])).optional() }),
    execute: async ({ projectId, userId, fields }: { projectId: string; userId: string; fields?: string[] }) =>
      appRequest(`${usersPath(projectId, userId)}${fields?.length ? `?fields=${fields.join(',')}` : ''}`),
  },
  blink_users_add: {
    description: `Add a person to an app: they get an email with a link to choose a password. Without an email it makes a test account and answers its password, once. ${NEEDS_ADMIN}`,
    inputSchema: z.strictObject({ projectId: z.string(), email: z.string().optional(), name: z.string().optional(), role: z.string().optional().describe("Their role in the app's own users table") }),
    execute: async ({ projectId, ...person }: { projectId: string; email?: string; name?: string; role?: string }) => appRequest(usersPath(projectId), { method: 'POST', body: person }),
  },
  blink_users_action: {
    description: `Do one thing for one person of an app: block (signs them out too), unblock, sign_out (everywhere), send_password_link (emails them), mark_verified. ${NEEDS_ADMIN}`,
    inputSchema: z.strictObject({ projectId: z.string(), userId: z.string(), action: z.enum(['block', 'unblock', 'sign_out', 'send_password_link', 'mark_verified']) }),
    execute: async ({ projectId, userId, action }: { projectId: string; userId: string; action: string }) =>
      action === 'block' || action === 'unblock'
        ? appRequest(usersPath(projectId, userId), { method: 'PUT', body: { blocked: action === 'block' } })
        : appRequest(usersPath(projectId, userId), { method: 'POST', body: { action } }),
  },
  blink_users_delete: {
    description: `Delete a person's account in an app, with their sign-in and their row in its users table. Can't be undone. ${NEEDS_ADMIN}`,
    inputSchema: z.strictObject({ projectId: z.string(), userId: z.string(), ...confirmInput }),
    execute: async ({ projectId, userId, confirm }: { projectId: string; userId: string; confirm?: boolean }) => {
      confirmed(`This deletes the account of ${userId} in the app ${projectId}, with their sign-in and their row in the users table.`, { confirm })
      return appRequest(usersPath(projectId, userId), { method: 'DELETE' })
    },
  },
}
