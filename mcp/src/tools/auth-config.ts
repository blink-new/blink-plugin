import { z } from 'zod'
import { appRequest } from '../lib/api.js'
import { at } from '../shared/api-path.js'

export const authConfigTools = {
  blink_auth_get_config: {
    description: "Get the sign-in settings: providers (true, false, or the project's own credentials), mode, sign-ups, email verification, brand",
    inputSchema: z.strictObject({ projectId: z.string() }),
    execute: async ({ projectId }: { projectId: string }) =>
      appRequest(at`/api/projects/${projectId}/auth`),
  },
  blink_auth_set_config: {
    description: 'Change the sign-in settings: a provider, the mode, sign-ups, email verification. What you leave out stays as it is.',
    inputSchema: z.strictObject({
      projectId: z.string(),
      provider: z.string().optional().describe('google, github, microsoft, apple, email'),
      enabled: z.boolean().optional(),
      mode: z.enum(['managed', 'headless']).optional().describe("managed: Blink's sign-in page. headless: your own"),
      signUps: z.boolean().optional().describe('false: nobody can make a new account, whichever way they sign in'),
      verifyEmail: z.boolean().optional().describe('true: who signs in with a password must have verified their email address'),
    }),
    execute: async (input: { projectId: string; provider?: string; enabled?: boolean; mode?: string; signUps?: boolean; verifyEmail?: boolean }) => {
      if (!input.provider !== (input.enabled === undefined)) throw new Error('provider and enabled go together. Nothing was changed.')
      const email = {
        ...(input.signUps !== undefined && { allow_signup: input.signUps }),
        ...(input.verifyEmail !== undefined && { require_verification: input.verifyEmail }),
      }
      // Blink merges this into the settings as they are now, and keeps the project's own credentials through a switch.
      const change = {
        ...(input.mode && { mode: input.mode }),
        ...(input.provider && { providers: { [input.provider]: input.enabled } }),
        ...(Object.keys(email).length && { email }),
      }
      if (!Object.keys(change).length) throw new Error('Name what to change. Nothing was changed.')
      return appRequest(at`/api/projects/${input.projectId}/auth`, { method: 'PUT', body: change })
    },
  },
}
