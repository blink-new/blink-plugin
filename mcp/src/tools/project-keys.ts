import { z } from 'zod'
import { ApiError, appRequest, ToolRefusal } from '../lib/api.js'
import { confirmed, confirmInput } from '../lib/confirm.js'
import { savePrivately } from '../lib/local-file.js'
import { fileToWrite } from '../lib/project-folder.js'
import { at } from '../shared/api-path.js'

// A project's own keys. A secret key is shown once, so it is decided where it goes before it is made.

const projectId = z.string()
const keysOf = (id: string) => at`/api/project/${id}/api-keys`
const whereTo = {
  saveTo: z.string().optional().describe('Path in the project of a file to write it into, which only the user can read. Prefer this'),
  show: z.boolean().optional().describe('true: put it into the answer, and so into this conversation. Only when the user asks to see it'),
  replace: z.boolean().optional().describe('true: replace the file that is there'),
}
interface WhereTo { saveTo?: string; show?: boolean; replace?: boolean }

async function decided({ saveTo, show, replace }: WhereTo): Promise<WhereTo> {
  if (!saveTo && !show) throw new ToolRefusal('SAY_WHERE', 'Nothing was changed.', 'Say where the secret goes: saveTo, a file in the project, or show: true when the user wants to see it here.')
  return { show, replace, ...(saveTo && { saveTo: await fileToWrite(saveTo, { env: true, replace }) }) }
}
/** If the file can't be written after all, the secret has to be in the answer: nobody could get it again. */
async function handedOver(secret: string, { saveTo, show, replace }: WhereTo): Promise<Record<string, unknown>> {
  const failed = saveTo ? await savePrivately(saveTo, `${secret}\n`, replace).then(() => null, (error: Error) => error.message) : null
  return { ...(saveTo && !failed && { saved_to: saveTo }), ...(failed && { not_saved: failed }), ...((show || failed) && { value: secret }) }
}

const ENDS = {
  publishable: 'This replaces the publishable key. The old one stops working at once: every web and mobile app that is out with it stops reaching Blink until it has the new key and is deployed again.',
  secret: 'This replaces the secret key. The old one works for 5 more minutes. A Blink backend gets the new one by itself; any other server has to get it in that time.',
}

interface RotateInput extends WhereTo { projectId: string; type: 'publishable' | 'secret'; acceptDataLoss?: boolean; confirm?: boolean }
async function rotate(input: RotateInput) {
  const where = input.type === 'secret' ? await decided(input) : input
  confirmed(ENDS[input.type], input)
  const reply = await appRequest(`${keysOf(input.projectId)}/rotate`, { body: { type: input.type, ...(input.acceptDataLoss && { acknowledge_encrypted_data_loss: true }) } }).catch((error: unknown) => {
    // Blink's servers from before they took a workspace key here fail without a code, and before they change anything.
    if (!(error instanceof ApiError) || error.status !== 500 || error.code) throw error
    throw new ToolRefusal('NOT_AVAILABLE_YET', `Replacing a ${input.type} key with a workspace key isn't available yet.`, `The user can replace it in the console: https://developers.blink.new/project/${encodeURIComponent(input.projectId)}/keys. blink_project_keys_list says when each key was made.`)
  }) as { key: string; id: string }
  if (input.type === 'publishable') return { type: input.type, id: reply.id, key: reply.key, next: 'Put it into the app’s .env, build and deploy again.' }
  return { type: input.type, id: reply.id, ...await handedOver(reply.key, where), note: 'Blink can’t show this key again.' }
}

export const projectKeyTools = {
  blink_project_keys_list: {
    description: 'A project’s publishable and secret key, masked, with when each was made. For the publishable key itself call blink_project_keys.',
    inputSchema: z.object({ projectId }),
    execute: async (input: { projectId: string }) => appRequest(keysOf(input.projectId)),
  },
  blink_project_keys_rotate: {
    description: 'Replace a project’s publishable or secret key. Needs an API key with the permission admin; without it the answer has the link where the user turns that on.',
    inputSchema: z.object({
      projectId, type: z.enum(['publishable', 'secret']), ...whereTo,
      acceptDataLoss: z.boolean().optional().describe('For a backend that encrypts data with the secret key: true only if the user agrees that this data can never be read again'), ...confirmInput,
    }),
    execute: rotate,
  },
  blink_project_webhook_secret: {
    description: 'The secret that signs the webhooks of a project’s Blink agent, for a server outside Blink. renew: true makes a new one; the old one is good for 24 more hours.',
    inputSchema: z.object({ projectId, renew: z.boolean().optional(), ...whereTo, ...confirmInput }),
    execute: async (input: WhereTo & { projectId: string; renew?: boolean; confirm?: boolean }) => {
      const where = await decided(input)
      if (input.renew) confirmed('This makes a new webhook secret. The old one works for 24 more hours; every server that checks webhooks has to get the new one in that time.', input)
      const { secret } = await appRequest(`${keysOf(input.projectId)}/webhook-secret`, { method: input.renew ? 'POST' : 'GET' }) as { secret: string }
      return { ...await handedOver(secret, where), ...(input.renew && { renewed: true }) }
    },
  },
}
