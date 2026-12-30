import { z } from 'zod'
import { ToolRefusal } from './api.js'

/** Spread into the schema of a tool that does what can't be undone: deleting, ending a key, replacing data. */
export const confirmInput = {
  confirm: z.boolean().optional().describe('true: do it. Set it only after the user agreed to what would be lost.'),
}

/** Call this first. Without `confirm: true` nothing is sent, and the answer says what would be lost: `what`, as a sentence. */
export function confirmed(what: string, input: { confirm?: boolean }): void {
  if (input.confirm === true) return
  throw new ToolRefusal('CONFIRMATION_NEEDED', `${what} Nothing was changed.`, 'Tell the user what would be lost and ask. If they agree, call this tool again with the same input and confirm: true.')
}
