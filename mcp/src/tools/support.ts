import { z } from 'zod'
import { ApiError, appRequest } from '../lib/api.js'
import { needsPersonResult } from '../lib/person.js'
import { attach } from '../lib/support-files.js'
import { at } from '../shared/api-path.js'

interface Message { id: string }
interface Thread { id: string; status: string; messages: Message[]; answered: boolean; only_for_the_person: number; closed_as?: string; note?: string; /** Whether support may answer the newest message of a key with facts about the account. */ about_account?: boolean; needs_person: { url: string } }

const TICKETS = '/api/v1/support/tickets'
const pathOf = (id: string) => TICKETS + at`/${id}`
const ticketId = z.string().describe('Starts with stk_')
const messageInput = {
  message: z.string().describe('What happened, what the user expected and what you tried. Up to 10,000 characters. No passwords, no keys'),
  files: z.array(z.string()).max(5).optional().describe('Paths of files in the project to attach: pictures, PDF, Word, Excel, ZIP or any text, such as a log. Each up to 10 MB. Needs a key with the permission admin'),
  account: z.boolean().optional().describe('true: it is about the account, such as a charge. Support may then answer with facts, and changes nothing. Needs a key with the permission admin'),
}
const WHO = 'Any key gets general help. A key with the permission admin also gets facts about the account; without it the answer is one link where the user allows it once.'

const nextFor = (t: Thread): string => {
  if (t.closed_as) return 'Tell the user what the note says.'
  if (!t.answered) return `No answer yet. Most come within a few minutes: call blink_support_get with ticketId "${t.id}" later, and go on with something else until then.`
  const last = t.messages.at(-1)
  return `Tell the user what support says.${t.about_account === false ? ' It is general help: for facts about the account, such as a charge, reply with account: true.' : ''}${last && t.status !== 'closed' ? ` When they say it is solved: blink_support_solve with seen: "${last.id}".` : ''}`
}

/** The ticket, and what to do with it. What a key doesn't get is said, so nobody waits for it. */
function threadResult({ ticket }: { ticket: Thread }) {
  const hidden = ticket.only_for_the_person
  return {
    ...ticket, next: nextFor(ticket),
    ...(hidden > 0 && !ticket.note && { note: `${hidden} more ${hidden === 1 ? 'message is' : 'messages are'} only for the person this ticket belongs to. They read them at ${ticket.needs_person.url}` }),
  }
}

interface MessageInput { message: string; files?: string[]; account?: boolean }
/** The files go up first, so nothing is opened or written when one doesn't arrive. */
async function send(path: string, { message, files, account }: MessageInput, body: Record<string, unknown> = {}, ticket?: string) {
  const attachments = await attach(files, ticket)
  try {
    return threadResult(await appRequest(path, { method: 'POST', body: { ...body, message, ...(account && { account }), ...(attachments.length && { attachments }) } }) as { ticket: Thread })
  } catch (error) {
    // Nothing to wait for and nothing to send again: this question is the user's own to ask.
    const asked = error instanceof ApiError && error.code === 'SUPPORT_ACCOUNT_NEEDS_PERSON' ? needsPersonResult(error) : null
    if (!asked) throw error
    return { ...asked, next: 'Show the user the link. They ask this themselves there, signed in. Nothing was sent from here.' }
  }
}

export const supportTools = {
  blink_support_open: {
    description: `Ask Blink support, when an error's hint and the guides did not help, or for a question about the account. The user gets each answer by email too. ${WHO}`,
    inputSchema: z.strictObject({ subject: z.string().describe('Up to 100 characters'), ...messageInput }),
    execute: async ({ subject, ...input }: MessageInput & { subject: string }) => send(TICKETS, input, { subject }),
  },
  blink_support_list: {
    description: 'The support tickets that keys of this workspace opened, newest first. With all: true also those the user opened signed in or by email, which needs a key with the permission admin.',
    inputSchema: z.strictObject({ all: z.boolean().optional(), limit: z.number().int().min(1).max(100).default(20), cursor: z.string().optional().describe('next_cursor of the page before') }),
    execute: async ({ all, limit, cursor }: { all?: boolean; limit: number; cursor?: string }) => appRequest(`${TICKETS}?${new URLSearchParams({ limit: String(limit), ...(all && { all: 'true' }), ...(cursor && { cursor }) })}`),
  },
  blink_support_get: {
    description: `Read a support ticket and its answers. ${WHO}`,
    inputSchema: z.strictObject({ ticketId }),
    execute: async (input: { ticketId: string }) => threadResult(await appRequest(pathOf(input.ticketId)) as { ticket: Thread }),
  },
  blink_support_reply: {
    description: 'Write again on a support ticket. A closed one is open again',
    inputSchema: z.strictObject({ ticketId, ...messageInput }),
    execute: async ({ ticketId: id, ...input }: MessageInput & { ticketId: string }) => send(`${pathOf(id)}/messages`, input, {}, id),
  },
  blink_support_solve: {
    description: 'Close a support ticket, once the user says it is solved. When support wrote something newer than the message you name, it stays open. Needs a key with the permission admin.',
    inputSchema: z.strictObject({ ticketId, seen: z.string().describe('id of the last message you read in blink_support_get') }),
    execute: async ({ ticketId: id, seen }: { ticketId: string; seen: string }) => {
      const { ticket } = await appRequest(pathOf(id), { method: 'PATCH', body: { status: 'closed', seen } }) as { ticket: Thread }
      if (ticket.status === 'closed') return { ...ticket, next: 'It is closed. Writing on it again opens it.' }
      return { ...threadResult({ ticket }), closed: false, next: 'Still open: support wrote something newer. Tell the user what it says, and ask again whether it is solved.' }
    },
  },
}
