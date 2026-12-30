import { z } from 'zod'

/** Spread into the schema of a tool that spends the plan's credits. */
export const creditInput = {
  confirm: z.boolean().optional().describe('true: do it. Leave it out to get the price only. Set it only after the user agreed to that price.'),
  maxCredits: z.number().nonnegative().optional().describe('The price the user agreed to. Nothing is done when it costs more.'),
}
export interface CreditInput { confirm?: boolean; maxCredits?: number }

/** What to answer instead of doing it: the price, or null when it is free or the user agreed. */
export function priceFirst(what: string, credits: number | undefined, { confirm, maxCredits }: CreditInput) {
  if (credits === undefined || !Number.isFinite(credits) || credits < 0) throw new Error('Blink did not say what this costs, so nothing was done.')
  if (maxCredits !== undefined && credits > maxCredits) throw new Error(`${what} costs ${credits} credits, more than the ${maxCredits} the user agreed to. Nothing was done. Ask them again.`)
  if (!credits || (confirm === true && maxCredits !== undefined)) return null
  return { done: false, what, credits, next: `Tell the user the price and ask. If they agree, call this tool again with the same input and confirm: true, maxCredits: ${credits}.` }
}
