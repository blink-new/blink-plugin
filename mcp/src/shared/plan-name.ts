const NAMES: Record<string, string> = { free: 'Free', starter: 'Starter', pro: 'Pro', max: 'Max', team: 'Business' }

/**
 * A plan as Blink's pages call it (auto-engineer src/lib/tiers/tiers.ts, TIER_DISPLAY_NAMES): Business is stored as `team`, and
 * a workspace from the old pricing as `legacy-pro-50-250`. Scripts read the stored value, so JSON keeps it beside the name.
 */
export const planName = (plan: string): string => NAMES[plan.replace(/^legacy-([a-z]+).*$/, '$1')] ?? plan
