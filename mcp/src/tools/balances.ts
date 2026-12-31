import { z } from 'zod'
import { appRequest } from '../lib/api.js'
import { buy } from '../lib/buy.js'
import { purchaseInput, type PurchaseInput } from '../lib/purchase.js'
import { at } from '../shared/api-path.js'

const TWICE = 'The first call only gives the price. If a call ends without an answer, repeat it with the same input: it never buys twice. The first time, the answer may be a link where a person types in a card.'
const amountInput = { amountUsd: z.number().int().positive().describe('Whole dollars. Ask the user which amount; never pick one for them'), again: z.string().max(100).optional().describe('For the same amount once more: the purchaseId of the purchase it follows, from the answer that says it is there already. Only when the user wants it twice') }
type Amount = PurchaseInput & { amountUsd: number; again?: string }

const LATER = "Leave everything out to read the setting. Switching it on charges nothing now: later it charges the owner's card by itself, with nobody asked. So switch it on, or change its amounts, only after the user agreed to exactly these amounts. What is left out stays as it was. Only for the owner's own key, and the owner gets an email."
const reloadInput = {
  on: z.boolean().optional().describe('true or false to change it'),
  belowUsd: z.number().int().positive().optional().describe('Add when less than this is left, in dollars'),
  amountUsd: z.number().int().positive().optional().describe('Dollars to add each time'),
}
interface ReloadInput { on?: boolean; belowUsd?: number; amountUsd?: number; maxMonthlyUsd?: number | null }

async function reload(path: string, { on, belowUsd, amountUsd, maxMonthlyUsd }: ReloadInput) {
  const amounts = { ...(belowUsd !== undefined && { below_usd: belowUsd }), ...(amountUsd !== undefined && { amount_usd: amountUsd }), ...(maxMonthlyUsd !== undefined && { max_monthly_usd: maxMonthlyUsd }) }
  const named = Object.keys(amounts).length > 0
  if (on === undefined && !named) return appRequest(`${path}/reload`)
  if (!on && named) throw new Error('Amounts go with on: true. Switching it off keeps them as they are. Nothing was changed.')
  return appRequest(`${path}/reload`, { method: 'PUT', body: { enabled: on, ...amounts } })
}

/** Filling the balances: AI balance, credits, their automatic reload, and which project may spend them. */
export const balanceTools = {
  blink_ai_balance_add: {
    description: `Add dollars to the AI balance with the card on file. A payment fee comes on top. ${TWICE} Needs a paid plan.`,
    inputSchema: z.strictObject({ ...amountInput, ...purchaseInput }),
    execute: async (input: Amount) => buy('/api/v1/ai-balance', { amount_usd: input.amountUsd }, input),
  },
  blink_ai_balance_reload: {
    description: `Automatic reload of the AI balance. ${LATER}`,
    inputSchema: z.strictObject(reloadInput),
    execute: async (input: ReloadInput) => reload('/api/v1/ai-balance', input),
  },
  blink_credits_buy: {
    description: `Buy credits for an amount in dollars with the card on file. Larger amounts come with a bonus; the price says how many credits it is. ${TWICE}`,
    inputSchema: z.strictObject({ ...amountInput, ...purchaseInput }),
    execute: async (input: Amount) => buy('/api/v1/credits', { amount_usd: input.amountUsd }, input),
  },
  blink_credits_reload: {
    description: `Automatic reload of credits, one setting for every workspace the owner has. ${LATER}`,
    inputSchema: z.strictObject({ ...reloadInput, maxMonthlyUsd: z.number().int().positive().nullable().optional().describe('The most it may charge the card by itself in a month; null for no limit. It stops no call: what there is goes on being spent') }),
    execute: async (input: ReloadInput) => reload('/api/v1/credits', input),
  },
  blink_project_credits: {
    description: "Whether a project that a coding agent started without an account may spend the workspace's credits, and letting it. Until then AI, web data, email and background tasks answer CREDITS_OFF. Every other project may from the start.",
    inputSchema: z.strictObject({ projectId: z.string(), on: z.literal(true).optional().describe('true: let it. Only after the user agreed') }),
    execute: async ({ projectId, on }: { projectId: string; on?: true }) => {
      const { off } = await appRequest(at`/api/project/${projectId}/credits`, on && { method: 'POST' }) as { off: boolean }
      return { projectId, credits_on: !off }
    },
  },
}
