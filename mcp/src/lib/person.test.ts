import { afterEach, describe, expect, it } from 'bun:test'
import { ApiError } from './api'
import { askWhetherDone, needsPersonResult } from './person'
import { agreedPurchase, quoteOnly } from './purchase'

const realFetch = globalThis.fetch
afterEach(() => { globalThis.fetch = realFetch })

describe('needs_person', () => {
  const ask = { id: 'np1.x', url: 'https://developers.blink.new/api-keys?key=wak_1&allow=buy', why: 'This key may not buy yet.', expires_at: null }

  it('a refusal that carries it becomes an answer with the link and the next step', () => {
    const result = needsPersonResult(new ApiError(403, 'no', { error: 'no', needs_person: ask }))
    expect(result).toMatchObject({ needs_person: ask, tell_the_user: `This key may not buy yet. Please open ${ask.url}` })
    expect(result?.next).toContain('blink_needs_person_status')
  })

  it('any other error stays an error', () => {
    expect(needsPersonResult(new ApiError(403, 'no', { error: 'no' }))).toBeNull()
    expect(needsPersonResult(new Error('no'))).toBeNull()
  })

  it('asks without a key, and a server that fails is no answer', async () => {
    const seen: RequestInit[] = []
    globalThis.fetch = (async (_url: string, init: RequestInit) => { seen.push(init); return new Response('', { status: 502 }) }) as unknown as typeof fetch
    expect((await askWhetherDone('np1.x')).status).toBe('waiting')
    expect(new Headers(seen[0].headers).get('authorization')).toBeNull()
    globalThis.fetch = (async () => Response.json({ status: 'done' })) as unknown as typeof fetch
    expect((await askWhetherDone('np1.x')).status).toBe('done')
  })
})

describe('buying', () => {
  const quote = { what: 'acme.com', total_usd: 12.99 }

  it('without confirm only the price comes back', () => {
    expect(agreedPurchase(quote, {})).toBeNull()
    expect(quoteOnly(quote)).toMatchObject({ bought: false, quote })
  })

  it('confirm alone buys nothing: the agreed price and the id belong to it', () => {
    expect(() => agreedPurchase(quote, { confirm: true })).toThrow('Nothing was bought')
    expect(() => agreedPurchase(quote, { confirm: true, maxPriceUsd: 12.98, requestId: 'r' })).toThrow('more than')
    expect(agreedPurchase(quote, { confirm: true, maxPriceUsd: 12.99, requestId: 'r' })).toEqual({ max_price_usd: 12.99, request_id: 'r' })
  })
})
