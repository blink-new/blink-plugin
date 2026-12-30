import { afterEach, describe, expect, it } from 'bun:test'
import { answer, failure } from './answer'
import { ApiError, appRequest } from './api'
import { confirmed } from './confirm'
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

describe('what a program reads', () => {
  const body = { error: 'Too many calls', message: 'Too many calls', code: 'RATE_LIMITED', hint: 'Wait.', docs: 'https://blink.new/x.md', request_id: 'req_1', retryable: true, fix: { needs_user: false }, details: { retry_after_sec: 3 } }

  it('an error keeps every field of the envelope, and the text stays as it was', async () => {
    process.env.BLINK_API_KEY = 'blnk_ak_test'
    globalThis.fetch = (async () => Response.json(body, { status: 429 })) as unknown as typeof fetch
    const result = failure(await appRequest('/api/v1/projects').catch((e: unknown) => e))
    expect(result.isError).toBe(true)
    expect(result.structuredContent).toEqual({ error: { message: 'Too many calls', status: 429, code: 'RATE_LIMITED', hint: 'Wait.', docs: 'https://blink.new/x.md', request_id: 'req_1', retryable: true, fix: { needs_user: false }, details: { retry_after_sec: 3 } } })
    expect(result.content[0].text).toStartWith('Error: Too many calls')
    expect(result.content[0].text).toContain('"code":"RATE_LIMITED"')
  })

  it('a step for a person is no error', () => {
    const result = failure(new ApiError(403, 'no', { needs_person: { id: 'np1.x', url: 'https://blink.new/x', why: 'Because.' } }))
    expect(result.isError).toBeUndefined()
    expect(result.structuredContent).toMatchObject({ needs_person: { url: 'https://blink.new/x' } })
  })

  it('any other failure still says what it was, and a result stays as it is', () => {
    expect(failure(new Error('No Blink key found'))).toMatchObject({ isError: true, structuredContent: { error: { message: 'No Blink key found' } } })
    expect(answer({ a: 1 })).toEqual({ content: [{ type: 'text', text: '{\n  "a": 1\n}' }] })
  })

  it('what cannot be undone is not sent without confirm: true', () => {
    const refused = (() => { try { confirmed('This deletes shop-a1b2c3d4.', {}); return null } catch (e) { return failure(e) } })()
    expect(refused).toMatchObject({ isError: true, structuredContent: { error: { code: 'CONFIRMATION_NEEDED' } } })
    expect(refused?.content[0].text).toContain('Nothing was changed')
    expect(() => confirmed('This deletes shop-a1b2c3d4.', { confirm: true })).not.toThrow()
  })
})
