import { z } from 'zod'
import { appRequest } from '../lib/api.js'
import { buy } from '../lib/buy.js'
import { answeredBy, askedInput } from '../lib/person.js'
import { purchaseInput, type PurchaseInput } from '../lib/purchase.js'
import { balanceTools } from './balances.js'
import { billTools } from './bill.js'

const TWICE = 'The first call only gives the price. If a call ends without an answer, repeat it with the same input: it never buys twice.'
interface UpgradeInput extends PurchaseInput { plan: string; credits?: number; interval?: 'month' | 'year' }

/** The plan: what it is, moving up, and the two steps only its owner takes. Invoices, cards and billing details: bill.ts. Credits and the AI balance: balances.ts. */
export const planTools = {
  blink_plan: {
    description: "The workspace's plan and what happens to it next (it renews, ends or changes, or a payment is open), and the plans above it with their prices here.",
    inputSchema: z.strictObject({}),
    execute: async () => appRequest('/api/v1/plan'),
  },
  blink_plan_upgrade: {
    description: `Buy a first plan, a bigger one, or the same one by the year, with the card on file. ${TWICE} The new price is charged now and a new period starts today; \`then\` in the price is what it costs each time after that. Credits that were not used come along. The first time, or when the bank asks, the answer is a link where a person pays.`,
    inputSchema: z.strictObject({
      plan: z.string().describe('starter, pro, max or business, or an id from blink_plan such as max-1200'),
      credits: z.number().int().positive().optional().describe('max and business: the size, by its credits. The size the workspace has, or the next one up, when left out'),
      interval: z.enum(['month', 'year']).optional().describe('How it is paid. As today when left out'),
      ...purchaseInput,
    }),
    execute: async ({ plan, credits, interval, ...input }: UpgradeInput) => buy('/api/v1/plan', { plan, ...(credits !== undefined && { credits }), ...(interval && { interval }) }, input),
  },
  blink_plan_link: {
    description: 'End the plan (cancel), or keep it after all (resume: takes back a cancellation, a pause or a change that is on its way). Neither is done by this tool: the answer is a link where the owner of the workspace decides.',
    inputSchema: z.strictObject({
      step: z.enum(['cancel', 'resume']),
      ...askedInput,
    }),
    execute: async (input: { step: 'cancel' | 'resume'; asked?: string }) => answeredBy('PLAN_NEEDS_PERSON', () => appRequest('/api/v1/plan/link', { body: input })),
  },
  ...billTools,
  ...balanceTools,
}
