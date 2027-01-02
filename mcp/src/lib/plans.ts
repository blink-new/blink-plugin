import { planName } from '../shared/plan-name.js'

/** What to name where Pro is the least plan that will do: Business has all of it for less. The API says it in the same words
 *  (auto-engineer blink-apis/lib/plan-tiers/words.ts); change both together. */
export const PRO_PLANS = 'the Business plan (from $40 a month), Pro or Max'

/** An answer of Blink with the plan's name beside the stored value, which is `team` for Business. */
export const withPlanName = <T extends object>(answer: T, stored: unknown): T & { plan_name?: string } =>
  (typeof stored === 'string' ? { ...answer, plan_name: planName(stored) } : answer)
