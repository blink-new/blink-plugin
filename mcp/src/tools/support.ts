import { z } from 'zod'
import { appRequest } from '../lib/api.js'
import { at } from '../shared/api-path.js'

interface Thread { id: string; answered: boolean; only_for_the_person: number; needs_person: { url: string } }

const TICKETS = '/api/v1/support/tickets'
const pathOf = (id: string) => TICKETS + at`/${id}`
const ticketId = z.string().describe('Starts with stk_')
const message = z.string().describe('What happened, what the user expected and what you tried. Up to 10,000 characters. No passwords, no keys')
const GENERAL = "Support answers a key with general help only, never with facts about an account. For the plan, a charge or a refund, give the user needs_person.url: they go on with the ticket there, signed in."

/** The ticket, and what to do with it. What a key doesn't get is said, so nobody waits for it. */
function threadResult({ ticket }: { ticket: Thread }) {
  const hidden = ticket.only_for_the_person
  return {
    ...ticket,
    next: ticket.answered
      ? 'Tell the user what support says.'
      : `No answer yet. Most come within a few minutes: call blink_support_get with ticketId "${ticket.id}" later, and go on with something else until then.`,
    ...(hidden > 0 && { note: `${hidden} more ${hidden === 1 ? 'message is' : 'messages are'} only for the person this ticket belongs to. They read them at ${ticket.needs_person.url}` }),
  }
}

export const supportTools = {
  blink_support_open: {
    description: `Ask Blink support, when an error's hint and the guides did not help. The user gets each answer by email too. ${GENERAL}`,
    inputSchema: z.strictObject({ subject: z.string().describe('Up to 100 characters'), message }),
    execute: async (input: { subject: string; message: string }) => threadResult(await appRequest(TICKETS, { method: 'POST', body: input }) as { ticket: Thread }),
  },
  blink_support_list: {
    description: 'The support tickets that keys of this workspace opened, newest first. Tickets a person opened signed in are not among them',
    inputSchema: z.strictObject({ limit: z.number().int().min(1).max(100).default(20), cursor: z.string().optional().describe('next_cursor of the page before') }),
    execute: async ({ limit, cursor }: { limit: number; cursor?: string }) => appRequest(`${TICKETS}?${new URLSearchParams({ limit: String(limit), ...(cursor && { cursor }) })}`),
  },
  blink_support_get: {
    description: `Read a support ticket and its answers. ${GENERAL}`,
    inputSchema: z.strictObject({ ticketId }),
    execute: async (input: { ticketId: string }) => threadResult(await appRequest(pathOf(input.ticketId)) as { ticket: Thread }),
  },
  blink_support_reply: {
    description: 'Write again on a support ticket. A closed one is open again',
    inputSchema: z.strictObject({ ticketId, message }),
    execute: async (input: { ticketId: string; message: string }) => threadResult(await appRequest(`${pathOf(input.ticketId)}/messages`, { method: 'POST', body: { message: input.message } }) as { ticket: Thread }),
  },
}
