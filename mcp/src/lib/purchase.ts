import { randomUUID } from 'node:crypto'
import { z } from 'zod'

/** What the server says it costs. `total_usd` is what the card is charged, with tax when it is known. */
export interface Quote { what: string; total_usd: number; lines?: { label: string; usd: number }[] }

/** Spread into the schema of a tool that buys something. */
export const purchaseInput = {
  confirm: z.boolean().optional().describe('true: buy it. Leave it out to get the price only. Set it only after the user agreed to that price.'),
  maxPriceUsd: z.number().nonnegative().optional().describe('The price the user agreed to. Nothing is bought when it costs more.'),
  requestId: z.string().max(100).optional().describe('From the answer with the price. The same one never buys twice.'),
}
export interface PurchaseInput { confirm?: boolean; maxPriceUsd?: number; requestId?: string }

const cents = (amount: number) => Math.round(amount * 100)

/** The price, and how to go on. Nothing is bought. */
export const quoteOnly = (quote: Quote) => {
  const requestId = randomUUID()
  return {
    bought: false, quote, requestId,
    next: `Tell the user the price and ask. If they agree, call this tool again with the same input and confirm: true, maxPriceUsd: ${quote.total_usd.toFixed(2)}, requestId: "${requestId}".`,
  }
}

/** Null: only the price was asked for. Otherwise what to send with the purchase. Enough by itself where the server compares the price, so a call that is repeated asks for no new one. */
export function agreed(input: PurchaseInput): { max_price_usd: number; request_id: string } | null {
  if (input.confirm !== true) return null
  if (input.maxPriceUsd === undefined || !input.requestId) throw new Error('confirm: true needs maxPriceUsd and requestId, both from the answer with the price. Nothing was bought.')
  return { max_price_usd: input.maxPriceUsd, request_id: input.requestId }
}

/** Null: only the price was asked for, so answer `quoteOnly(quote)`. Otherwise what to send with the purchase. Throws when the user's price doesn't cover it. */
export function agreedPurchase(quote: Quote, input: PurchaseInput): { max_price_usd: number; request_id: string } | null {
  if (!Number.isFinite(quote.total_usd) || quote.total_usd < 0) throw new Error('Blink did not say what this costs, so nothing was bought.')
  const yes = agreed(input)
  if (yes && cents(quote.total_usd) > cents(yes.max_price_usd)) {
    throw new Error(`${quote.what} costs $${quote.total_usd.toFixed(2)}, more than the $${yes.max_price_usd.toFixed(2)} the user agreed to. Nothing was bought. Ask them again.`)
  }
  return yes
}
