import { z } from 'zod'
import { appRequest } from '../lib/api.js'
import { buy } from '../lib/buy.js'
import { confirmed, confirmInput } from '../lib/confirm.js'
import { answeredBy, askedInput } from '../lib/person.js'
import { purchaseInput, type PurchaseInput } from '../lib/purchase.js'
import { at } from '../shared/api-path.js'

const OWNER = "Only for the key of the workspace's owner, with the permission admin."
const pageInput = (most: number, usual: number) => ({ limit: z.number().int().min(1).max(most).optional().describe(`How many. ${usual} when left out`), cursor: z.string().optional().describe('next_cursor of the page before') })
interface Page { limit?: number; cursor?: string }
const page = ({ limit, cursor }: Page) => new URLSearchParams({ ...(limit !== undefined && { limit: String(limit) }), ...(cursor && { cursor }) })

const DETAILS = '/api/v1/billing/details', CARDS = '/api/v1/billing/cards'
const part = z.string().optional()
const detailsInput = {
  email: part.describe('Where receipts and invoices go'),
  name: part.describe('The company or person on the invoices'),
  address: z.strictObject({ line1: part, line2: part, city: part, state: part, postal_code: part, country: z.string().describe('Two letters, such as US or DE') }).optional().describe('Replaces the whole address'),
  addTaxId: z.strictObject({ type: z.string().describe('Such as eu_vat, gb_vat, us_ein, in_gst or br_cnpj'), value: z.string() }).optional(),
  removeTaxId: part.describe('The id of one of tax_ids (txi_...)'),
}
interface DetailsInput { email?: string; name?: string; address?: Record<string, string | undefined>; addTaxId?: { type: string; value: string }; removeTaxId?: string }
interface CardsInput { do?: 'add' | 'remove_backup'; backup?: boolean; asked?: string; confirm?: boolean }

/** What was billed and paid, paying what is open, who the bill is made out to, and the cards. */
export const billTools = {
  blink_billing_invoices: {
    description: `The workspace's invoices, newest first, with links to each page, PDF and receipt. \`payable\`: it waits to be paid. ${OWNER}`,
    inputSchema: z.strictObject(pageInput(100, 20)),
    execute: async (input: Page) => appRequest(at`/api/v1/billing/invoices?${page(input)}`),
  },
  blink_billing_purchases: {
    description: `Everything that was paid or refunded in the workspace: plans, credits, balances, domains. ${OWNER}`,
    inputSchema: z.strictObject(pageInput(25, 10)),
    execute: async (input: Page) => appRequest(at`/api/v1/billing/purchases?${page(input)}`),
  },
  blink_billing_pay: {
    description: "Pay an open invoice with the card on file, such as a renewal that failed. The first call only gives the amount. If a call ends without an answer, repeat it with the same input: it is never paid twice. When the card is declined or the bank asks, the answer is a link where a person pays. Only for the key of the workspace's owner.",
    inputSchema: z.strictObject({ invoiceId: z.string().optional().describe('From blink_billing_invoices. The newest one that waits when left out'), ...purchaseInput }),
    execute: async ({ invoiceId, ...input }: PurchaseInput & { invoiceId?: string }) => buy(at`/api/v1/billing/invoices/${invoiceId ?? 'open'}`, {}, input),
  },
  blink_billing_details: {
    description: `Who the invoices are made out to and where they go: email, name, address, tax IDs. Give what should change; the rest stays. Nothing given: only shows them. Invoices that exist already don't change. ${OWNER}`,
    inputSchema: z.strictObject(detailsInput),
    execute: async ({ email, name, address, addTaxId, removeTaxId }: DetailsInput) => {
      const change = { ...(email !== undefined && { email }), ...(name !== undefined && { name }), ...(address && { address }), ...(addTaxId && { add_tax_id: addTaxId }), ...(removeTaxId && { remove_tax_id: removeTaxId }) }
      return Object.keys(change).length ? appRequest(DETAILS, { method: 'PATCH', body: change }) : appRequest(DETAILS)
    },
  },
  blink_billing_cards: {
    description: `The cards on file: brand, last four digits, which one pays, and which one the plan is renewed on (renews_plan). add: a link where a person types in a card; never ask anybody for a card number. remove_backup: no card stands in any more when a renewal fails. ${OWNER}`,
    inputSchema: z.strictObject({
      do: z.enum(['add', 'remove_backup']).optional().describe('Leave it out to see the cards'),
      backup: z.boolean().optional().describe('With add: the card that is charged only when a renewal fails, not the one that pays'),
      ...askedInput,
      ...confirmInput,
    }),
    execute: async ({ do: step, backup, asked, confirm }: CardsInput) => {
      if (step === undefined) return appRequest(CARDS)
      if (step === 'add') return answeredBy('CARD_NEEDS_PERSON', () => appRequest(CARDS, { body: { use: backup ? 'backup' : 'pays', ...(asked && { asked }) } }))
      confirmed('This removes the backup card. When a renewal fails, no other card is charged, and the plan can end.', { confirm })
      return appRequest(`${CARDS}/backup`, { method: 'DELETE' })
    },
  },
}
