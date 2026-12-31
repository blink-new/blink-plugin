import { expect, it } from 'bun:test'
import type { Signup } from './signups'
import { bothLinks, claimLink, deadline, stillShared } from './two-links'

const NOW = Date.parse('2027-01-01T00:00:00Z'), inHours = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString()
const signup: Signup = { project_id: 'todo-u0ab12cd34', api_key: 'blnk_tk_1', claim_token: 'clm_1', claim_link: 'https://blink.new/activate/link#clk_1', expires_at: inHours(71.5) }

it('counts what is left downwards, so nobody counts on time there is not', () => {
  expect(deadline('2027-01-03T23:59:00Z', NOW)).toEndWith('(in 71 hours)')
  expect(deadline('2027-01-01T01:59:59Z', NOW)).toEndWith('(in 119 minutes)')
  expect(deadline('2027-01-01T00:01:00Z', NOW)).toEndWith('(in 1 minute)')
  expect(deadline('2026-12-31T00:00:00Z', NOW)).toEndWith('(over)')
})

it('names both links, says who each is for, and holds no secret', () => {
  const both = bothLinks(signup, 'https://todo-u0ab12cd34.blinkdraft.app')
  const [share, claim] = both.tell_the_user.split('\n')
  expect(share).toBe('Send this to anyone: https://todo-u0ab12cd34.blinkdraft.app')
  expect(claim).toMatch(/^Only for you: claim it before .* \(in 71 hours\), or Blink deletes the project: https:\/\/blink\.new\/activate\/link#clk_1$/)
  expect(JSON.stringify([both, claimLink(signup)])).not.toMatch(/blnk_|clm_/)
})

it('speaks of the shared link after the claim only while it opens', () => {
  expect(stillShared({ url: 'https://x', until: inHours(5.5) })).toMatchObject({ shared_link: { url: 'https://x', note: expect.stringContaining('(in 5 hours)') } })
  expect(stillShared({ url: 'https://x', until: inHours(-1) })).toEqual({})
  expect(stillShared(undefined)).toEqual({})
})
