import { z } from 'zod'
import { ApiError, needsPersonStatus } from './api.js'

/** A step only a person can do: the page that opens exactly it, and an id to ask whether it is done. */
export interface NeedsPerson { id?: string; url: string; why: string; expires_at?: string | null }

const text = (value: unknown): string | undefined => (typeof value === 'string' && value ? value : undefined)

/** The answer for a refusal that one person can lift, or null for any other error. index.ts asks this for every tool. */
export function needsPersonResult(error: unknown) {
  const ask = error instanceof ApiError ? error.body?.needs_person as Partial<NeedsPerson> | undefined : undefined
  const url = text(ask?.url)
  if (!url) return null
  const id = text(ask?.id)
  const again = `call this tool again with the same input${id && (error as ApiError).body?.[SENT_BACK] ? ` and asked: "${id}"` : ''}.`
  const why = text(ask?.why) ?? 'A person has to do this step.'
  return {
    needs_person: { ...(id && { id }), url, why, expires_at: ask?.expires_at ?? null },
    tell_the_user: why.includes(url) ? why : `${why} Please open ${url}`,
    next: id
      ? `Show the user the link now. Then call blink_needs_person_status with id "${id}", and when it says done, ${again}`
      : `Show the user the link now. When they say it is done, ${again}`,
  }
}

const SENT_BACK = 'sent_back'
/** Spread into the schema of a tool whose link ends in a decision. */
export const askedInput = { asked: z.string().optional().describe('needs_person.id of the link this tool gave, once blink_needs_person_status says done: answers how it came out') }

/**
 * For a step that a person can finish in more than one way, such as keeping the plan after all: the next call sends its id
 * back, or they would be asked again. `code`: of this very step. A permission's link leads back to the same call as it was.
 */
export async function answeredBy<T>(code: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== code) throw error
    throw new ApiError(error.status, error.message, { ...error.body, [SENT_BACK]: true })
  }
}

/** For a step that is over once the person did it: `after` says what is true then, instead of "call this tool again". */
export async function personDoes(run: () => Promise<unknown>, after: string): Promise<unknown> {
  try {
    return await run()
  } catch (error) {
    const asked = needsPersonResult(error)
    if (!asked) throw error
    return { ...asked, next: `Show the user the link now. blink_needs_person_status with id "${asked.needs_person.id}" says when they have done it. ${after}` }
  }
}

const MOST_SECONDS = 50
const POLL_MS = 3_000

/** Asks until it is done or the time is up. Clients end a tool call after a minute, so it never waits longer than that. */
export async function askWhetherDone(id: string, waitSeconds = 0): Promise<{ status: string; next: string }> {
  const until = Date.now() + Math.min(waitSeconds, MOST_SECONDS) * 1000
  for (;;) {
    const status = await needsPersonStatus(id)
    if (status === 'done') return { status, next: 'Call the tool that was refused again, with the same input.' }
    if (status === 'expired') return { status, next: 'The link is over. Call the tool that was refused again to get a new one.' }
    if (Date.now() + POLL_MS > until) return { status, next: 'The user has not done it yet. Ask again in a while, or go on with something else.' }
    await new Promise((done) => setTimeout(done, POLL_MS))
  }
}
