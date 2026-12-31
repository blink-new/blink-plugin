import { z } from 'zod'
import { appRequest } from '../lib/api.js'
import { confirmed, confirmInput } from '../lib/confirm.js'
import { creditInput, priceFirst, type CreditInput } from '../lib/credits.js'
import { refuseToReplaceSite } from '../lib/deployments.js'
import { at } from '../shared/api-path.js'

interface Plans { status: string; tier: string; plans: { tier: string; credits_now: number }[] }
const path = (projectId: string, what: string) => at`/api/project/${projectId}/` + what

/** A named plan that isn't in the list is a smaller one: it starts with the next charge and costs nothing today. */
async function changePlan(projectId: string, now: Plans, tier: string, agreed: CreditInput) {
  if (tier === now.tier) return { unchanged: true, tier }
  if (now.status !== 'active') throw new Error(`Hosting of this project is ${now.status}, so it has no plan to change.`)
  const bigger = now.plans.find((plan) => plan.tier === tier), credits = bigger ? bigger.credits_now : 0
  return priceFirst(`The ${tier} hosting plan for the rest of this month`, credits, agreed)
    ?? appRequest(path(projectId, 'hosting/change-tier'), { body: { tier, expectedCredits: credits } })
}

const replacingInput = z.strictObject({
  projectId: z.string(),
  replaceDeployedSite: z.boolean().optional().describe('true replaces a site sent with `blink deploy --prod` by the Blink builder\'s version. Ask the user first'),
})
type ReplacingInput = z.infer<typeof replacingInput>

export const hostingTools = {
  blink_hosting_status: {
    description: 'Check hosting status — billing state, tier, production URL. Note: status="inactive" does NOT mean the site is down — a CLI-deployed project can be fully live while showing inactive (billing lifecycle not started).',
    inputSchema: z.strictObject({ projectId: z.string() }),
    execute: async ({ projectId }: { projectId: string }) =>
      appRequest(at`/api/project/${projectId}/hosting/status`),
  },
  blink_hosting_activate: {
    description: 'Turn hosting on for a project built in the Blink builder (blink.new) and publish the version saved there. Needs the Starter plan or higher. Never needed after `blink deploy --prod`: that site is live already, and this would replace it, so it is refused unless replaceDeployedSite is true.',
    inputSchema: replacingInput,
    execute: async ({ projectId, replaceDeployedSite }: ReplacingInput) => {
      await refuseToReplaceSite(projectId, replaceDeployedSite)
      return appRequest(at`/api/project/${projectId}/hosting/activate`, { method: 'POST', body: {} })
    },
  },
  blink_hosting_deactivate: {
    description: 'Deactivate hosting — takes the site offline and stops billing',
    inputSchema: z.strictObject({ projectId: z.string(), ...confirmInput }),
    execute: async ({ projectId, confirm }: { projectId: string; confirm?: boolean }) => {
      confirmed('This takes the live site offline for everyone until hosting is turned on again.', { confirm })
      return appRequest(at`/api/project/${projectId}/hosting/deactivate`, { method: 'POST', body: {} })
    },
  },
  blink_hosting_plan: {
    description: 'The hosting plan, what it includes and what the bigger ones cost in credits. With plan, change it: a bigger one starts now and costs the difference for the days left, so the first call only gives the price. A site sent with `blink deploy --prod` needs no plan.',
    inputSchema: z.strictObject({ projectId: z.string(), plan: z.string().regex(/^\d+[km]$/, 'A plan is named by its visits a month, such as 200k').optional(), ...creditInput }),
    execute: async (input: { projectId: string; plan?: string } & CreditInput) => {
      const now = await appRequest(path(input.projectId, 'hosting/change-tier')) as Plans
      return input.plan ? changePlan(input.projectId, now, input.plan, input) : now
    },
  },
  blink_hosting_traffic: {
    description: 'Visits of the live site this month against what the hosting plan includes. Up to an hour behind blink_analytics',
    inputSchema: z.strictObject({ projectId: z.string() }),
    execute: async ({ projectId }: { projectId: string }) => {
      const [traffic, status] = await Promise.all([appRequest(path(projectId, 'hosting/traffic')), appRequest(path(projectId, 'hosting/status'))]) as [{ visits: number; month: string; visitsStatus?: string }, { hosting_tier: string; monthly_visits: number }]
      if (traffic.visitsStatus) throw new Error('Blink could not count the visits just now. That is no zero: try again in a minute.')
      return { month: traffic.month, visits: traffic.visits, included: status.monthly_visits, plan: status.hosting_tier }
    },
  },
  blink_hosting_set: {
    description: 'Switch visitor analytics of the live site on or off, or let search engines list it or not',
    inputSchema: z.strictObject({ projectId: z.string(), analytics: z.boolean().optional().describe('Count visitors'), indexing: z.boolean().optional().describe('Search engines may list the site') }),
    execute: async (input: { projectId: string; analytics?: boolean; indexing?: boolean }) => {
      if (input.analytics === undefined && input.indexing === undefined) throw new Error('Say what to change: analytics or indexing.')
      const set = (what: string, enabled: boolean) => appRequest(path(input.projectId, what), { method: 'PATCH', body: { enabled } })
      if (input.analytics !== undefined) await set('hosting-analytics', input.analytics)
      if (input.indexing !== undefined) await set('indexing', input.indexing)
      return { saved: true, ...(input.analytics !== undefined && { analytics: input.analytics }), ...(input.indexing !== undefined && { indexing: input.indexing }) }
    },
  },
  blink_hosting_reactivate: {
    description: "Turn hosting on again after it was deactivated: billing restarts and the Blink builder's version is published. Needs the Starter plan or higher. Refused when it would replace a site sent with `blink deploy --prod`, unless replaceDeployedSite is true.",
    inputSchema: replacingInput,
    execute: async ({ projectId, replaceDeployedSite }: ReplacingInput) => {
      await refuseToReplaceSite(projectId, replaceDeployedSite)
      return appRequest(at`/api/project/${projectId}/hosting/reactivate`, { method: 'POST', body: {} })
    },
  },
}
