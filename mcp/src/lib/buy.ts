import { at } from '../shared/api-path.js'
import { ApiError, appRequest } from './api.js'
import { agreed, quoteOnly, type PurchaseInput, type Quote } from './purchase.js'
import { askUntil } from './wait-until.js'

/** `POST /api/v1/…/purchases` and `GET /api/v1/purchases/{id}` (auto-engineer `PurchaseView`). One that failed is an error. */
interface Purchase extends Quote { id: string; status: string; delivered_at?: string; error?: string; result?: Record<string, unknown> | null }
type Priced = Quote & { plans_first?: { why: string; url: string } }

/** Clients end a tool call after a minute, and the purchase itself has used some of that. */
const FOLLOW_SECONDS = 25
const DELIVERED = new Set(['completed', 'unpaid'])
const settled = ({ status }: Purchase): boolean => status !== 'processing'

function priceOf(quote: Priced) {
  const answer = quoteOnly(quote)
  return quote.plans_first ? { ...answer, next: `This workspace is on the Free plan: tell the user first what plans_first says. ${answer.next}` } : answer
}

/** Asked for again within ten minutes, or after a person paid for it on the page: what is there, and nothing is charged. */
function alreadyThere(error: unknown) {
  const purchase = error instanceof ApiError && error.code === 'ALREADY_ADDED' ? (error.body?.details as { purchase?: Purchase } | undefined)?.purchase : undefined
  if (!purchase) throw error
  return { bought: false, already: true, purchaseId: purchase.id, charged_before_usd: purchase.total_usd, ...(purchase.delivered_at && { bought_at: purchase.delivered_at }), ...purchase.result, next: `This amount was bought at bought_at and is there. Nothing was charged now. If the user asked once, it is done: tell them so. If they want the same amount once more, start anew: call this tool with amountUsd and again: "${purchase.id}", without confirm and requestId, for the price first.` }
}

/** The price first. With the user's yes, the purchase under the id from that answer, and a look until it is there. `path`: `/api/v1/credits`. */
export const buy = (path: string, wish: Record<string, unknown>, input: PurchaseInput & { again?: string }) =>
  pay(path, { ...wish, ...(input.again && { again: input.again }) }, input).catch(alreadyThere)

async function pay(path: string, asked: Record<string, unknown>, input: PurchaseInput) {
  const yes = agreed(input)
  if (!yes) return priceOf(await appRequest(`${path}/quote`, { body: asked }) as Priced)
  const first = await appRequest(`${path}/purchases`, { body: { ...asked, ...yes } }) as Purchase
  const purchase = settled(first) ? first : await askUntil(async () => await appRequest(at`/api/v1/purchases/${first.id}`) as Purchase, settled, FOLLOW_SECONDS, 3_000)
  if (!settled(purchase)) {
    return { bought: false, status: 'processing', purchaseId: purchase.id, next: 'The payment is still being confirmed, so do not start another one. Call this tool again with exactly the same input: it never buys twice, and says how it ended.' }
  }
  if (!DELIVERED.has(purchase.status)) throw new Error(purchase.error ?? 'It could not be delivered. Nothing was charged, or the money goes back. Ask for the price again to start anew.')
  return { bought: true, purchaseId: purchase.id, charged_usd: purchase.total_usd, ...purchase.result }
}
