import { z } from 'zod'
import { ApiError } from './api.js'

/** Clients end a tool call after a minute, so no tool waits longer than this. It is called again for more. */
const MOST_SECONDS = 50
export const waitInput = (what: string) => ({ waitSeconds: z.number().min(0).max(MOST_SECONDS).optional().describe(`Ask again and again until ${what}, up to ${MOST_SECONDS} seconds. Not yet? Call again later`) })

const passes = (error: unknown) => error instanceof ApiError && (error.status >= 500 || error.status === 429)

/** Asks once, or until `done` or the time is up. The last answer is the answer, done or not. A busy server is asked again. */
export async function askUntil<T>(ask: () => Promise<T>, done: (answer: T) => boolean, waitSeconds = 0, everyMs = 10_000): Promise<T> {
  const until = Date.now() + Math.min(waitSeconds, MOST_SECONDS) * 1000
  for (;;) {
    const again = Date.now() + everyMs <= until
    try {
      const answer = await ask()
      if (done(answer) || !again) return answer
    } catch (error) {
      if (!again || !passes(error)) throw error
    }
    await new Promise((next) => setTimeout(next, everyMs))
  }
}
