import { z } from 'zod'
import { ApiError, appRequest, ToolRefusal } from '../lib/api.js'
import { needsPersonResult } from '../lib/person.js'
import { attach } from '../lib/support-files.js'
import { at } from '../shared/api-path.js'

interface Message { id: string; written_by?: 'key' | 'person' }
interface Thread { id: string; status: string; opened_with?: 'key' | 'person'; messages: Message[]; answered: boolean; only_for_the_person: number; closed_as?: string; note?: string; /** Whether support may answer the newest message of a key with facts about the account. */ about_account?: boolean; needs_person: { url: string } }

const TICKETS = '/api/v1/support/tickets'
const pathOf = (id: string) => TICKETS + at`/${id}`
const ticketId = z.string().describe('Starts with stk_')
const messageInput = {
  message: z.string().describe('What happened, what the user expected and what you tried. Up to 10,000 characters. No passwords, no keys'),
  files: z.array(z.string()).max(5).optional().describe('Paths of files in the project to attach: pictures, PDF, Word, Excel, ZIP or any text, such as a log. Each up to 10 MB. Needs a key with the permission admin'),
}
const WHO = 'Any key gets general help. A key with the permission admin also gets facts about the account; without it the answer is one link where the user allows it once.'

/** One ticket, one kind of writer: where the user wrote, or may have written, a key only reads. */
const keyMayWrite = (t: Thread): boolean => t.opened_with !== 'person' && !t.only_for_the_person && !t.messages.some((m) => m.written_by === 'person')

const nextFor = (t: Thread): string => {
  if (t.closed_as) return 'Tell the user what the note says.'
  if (!t.answered) return `No answer yet. Most come within a few minutes: call blink_support_get with ticketId "${t.id}" later, and go on with something else until then.`
  const last = t.messages.at(-1)
  return `Tell the user what support says.${t.about_account === false ? ` It is general help: for facts about the account, such as a charge, call blink_support_open with account: true and aboutTicket: "${t.id}".` : ''}${!keyMayWrite(t) ? ` The user writes in this ticket, so you only read it. To ask more: blink_support_open with aboutTicket: "${t.id}".` : last && t.status !== 'closed' ? ` When they say it is solved: blink_support_solve with seen: "${last.id}".` : ''}`
}

/** The ticket, and what to do with it. What a key doesn't get is said, so nobody waits for it. */
function threadResult({ ticket }: { ticket: Thread }) {
  const hidden = ticket.only_for_the_person
  return {
    ...ticket, next: nextFor(ticket),
    ...(hidden > 0 && !ticket.note && { note: `${hidden} more ${hidden === 1 ? 'message is' : 'messages are'} only for the person this ticket belongs to. They read them at ${ticket.needs_person.url}` }),
  }
}

interface MessageInput { message: string; files?: string[] }
/** The files go up first, so nothing is opened or written when one doesn't arrive. */
async function send(path: string, { message, files }: MessageInput, body: Record<string, unknown> = {}, ticket?: string) {
  const attachments = await attach(files, ticket)
  try {
    return threadResult(await appRequest(path, { method: 'POST', body: { ...body, message, ...(attachments.length && { attachments }) } }) as { ticket: Thread })
  } catch (error) {
    // Nothing to wait for and nothing to send again: this question is the user's own to ask.
    const asked = error instanceof ApiError && error.code === 'SUPPORT_ACCOUNT_NEEDS_PERSON' ? needsPersonResult(error) : null
    if (!asked) throw error
    return { ...asked, next: 'Show the user the link. They ask this themselves there, signed in. Nothing was sent from here.' }
  }
}

/** Blink refuses a key where the user writes, for good: the way on is a ticket of its own that names this one. */
async function inTicket<T>(id: string, run: () => Promise<T>): Promise<T> {
  try { return await run() } catch (error) {
    if (!(error instanceof ApiError) || error.code !== 'SUPPORT_OPEN_A_NEW_TICKET') throw error
    throw new ToolRefusal(error.code, 'The user goes on in this ticket, so a key reads it and writes no more. Nothing was sent.', `Call blink_support_open with aboutTicket: "${id}", so support sees both. Don't try this again.`)
  }
}

export const supportTools = {
  blink_support_open: {
    description: `Ask Blink support, when an error's hint and the guides did not help, or for a question about the account. The user gets each answer by email too. ${WHO}`,
    inputSchema: z.strictObject({
      subject: z.string().describe('Up to 100 characters'), ...messageInput,
      account: z.boolean().optional().describe('true: it is about the account, such as a charge. Support may then answer with facts, and changes nothing. Needs a key with the permission admin'),
      aboutTicket: z.string().optional().describe('An earlier ticket this one goes on from, so support sees both'),
    }),
    execute: async ({ subject, account, aboutTicket, ...input }: MessageInput & { subject: string; account?: boolean; aboutTicket?: string }) =>
      send(TICKETS, input, { subject, ...(account && { account }), ...(aboutTicket && { about_ticket: aboutTicket }) }),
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
    description: 'Write again on a support ticket that a key opened. A closed one is open again. Where the user has written, or for a first question about the account, open a new ticket with aboutTicket',
    inputSchema: z.strictObject({ ticketId, ...messageInput }),
    execute: async ({ ticketId: id, ...input }: MessageInput & { ticketId: string }) => inTicket(id, () => send(`${pathOf(id)}/messages`, input, {}, id)),
  },
  blink_support_solve: {
    description: 'Close a support ticket, once the user says it is solved. When support wrote something newer than the message you name, it stays open. Needs a key with the permission admin.',
    inputSchema: z.strictObject({ ticketId, seen: z.string().describe('id of the last message you read in blink_support_get') }),
    execute: async ({ ticketId: id, seen }: { ticketId: string; seen: string }) => {
      const { ticket } = await inTicket(id, () => appRequest(pathOf(id), { method: 'PATCH', body: { status: 'closed', seen } })) as { ticket: Thread }
      if (ticket.status === 'closed') return { ...ticket, next: 'It is closed. Writing on it again opens it.' }
      return { ...threadResult({ ticket }), closed: false, next: 'Still open: support wrote something newer. Tell the user what it says, and ask again whether it is solved.' }
    },
  },
}
