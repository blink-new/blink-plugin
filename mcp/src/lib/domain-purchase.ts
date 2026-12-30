import { appRequest } from './api.js'
import { day, plainName } from './owned-domain.js'
import { agreed, quoteOnly, type PurchaseInput, type Quote } from './purchase.js'
import { at } from '../shared/api-path.js'

/** `POST /api/v1/domains/purchases` and `GET /api/v1/purchases/{id}` (auto-engineer `PurchaseView`). One that failed is an error. */
export interface Purchase extends Quote {
  id: string
  status: string
  error?: string
  result?: { state?: string; expires_at?: string | null; owner_must_confirm_email?: boolean } | null
}
type Asked = { action: 'buy' | 'renew' | 'transfer_in'; domain: string; [field: string]: unknown }

const POLL_MS = 3_000
/** Clients end a tool call after a minute, and the purchase itself has used some of that. */
const FOLLOW_MS = 25_000
const DELIVERED = new Set(['completed', 'unpaid'])

async function follow(purchase: Purchase, until = Date.now() + FOLLOW_MS): Promise<Purchase> {
  let now = purchase
  while (now.status === 'processing' && now.result?.state !== 'in_review' && Date.now() < until) {
    await new Promise((next) => setTimeout(next, POLL_MS))
    now = await appRequest(at`/api/v1/purchases/${now.id}`) as Purchase
  }
  return now
}

const waiting = (domain: string, { id, result }: Purchase) => ({
  bought: false, domain, status: result?.state === 'in_review' ? 'in_review' : 'processing', purchaseId: id,
  next: `${result?.state === 'in_review' ? `The registry is reviewing ${domain} itself, which can take days.` : `${domain} is still on its way.`} The user pays only for what is delivered. Look again with blink_domains_order, or call this tool again with the same input: it never buys twice.`,
})

const EMAIL = 'Tell the user: the registrar sent an email to the owner of the domain. The link in it has to be opened within 15 days, or the domain goes offline. blink_domains_owner sends it again.'

/** The price first. With the user's yes, the purchase under the id from that answer, and a look until it is there. */
export async function buyDomain(asked: Asked, input: PurchaseInput, secret: Record<string, string> = {}) {
  const ask = { ...asked, domain: plainName(asked.domain) }
  const yes = agreed(input)
  if (!yes) return quoteOnly(await appRequest('/api/v1/domains/quote', { body: ask }) as Quote)
  const purchase = await follow(await appRequest('/api/v1/domains/purchases', { body: { ...ask, ...secret, ...yes } }) as Purchase)
  if (purchase.status === 'processing') return waiting(ask.domain, purchase)
  if (!DELIVERED.has(purchase.status)) throw new Error(purchase.error ?? `${ask.domain} could not be delivered. Nothing was charged, or the money goes back. Ask for the price again to start anew.`)
  const until = day(purchase.result?.expires_at)
  return {
    bought: true, domain: ask.domain, purchaseId: purchase.id, ...(until && { registeredUntil: until }),
    ...(purchase.result?.owner_must_confirm_email && { next: EMAIL }),
  }
}
