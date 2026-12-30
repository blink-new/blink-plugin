import { z } from 'zod'
import { ApiError, appRequest } from '../lib/api.js'
import { at } from '../shared/api-path.js'

/** What `GET /api/domains/my` says about a domain bought on Blink. A paid order becomes a domain once registered. */
interface OwnDomain { id: string; domain: string; status?: string; connected_to_other_project?: boolean }
interface MyDomains { domains?: OwnDomain[]; orders?: OwnDomain[] }
/** Orders `/api/domains/connect` accepts (auto-engineer `CONNECTABLE_ORDER_STATUSES`). */
const PAID_ORDER = new Set(['paid', 'authorized'])

/** The connect route takes the domain's id, and a subdomain apart from the domain it belongs to. */
function pickOwnDomain(mine: MyDomains, asked: string): { own: OwnDomain; subdomain?: string } {
  const name = asked.trim().toLowerCase().replace(/\.$/, '')
  const held = [...(mine.domains ?? []), ...(mine.orders ?? []).filter((o) => PAID_ORDER.has(o.status ?? ''))]
  const own = held.find((d) => d.id === asked || d.domain.toLowerCase() === name)
  if (own) return { own }
  const parent = held.filter((d) => name.endsWith(`.${d.domain.toLowerCase()}`)).sort((a, b) => b.domain.length - a.domain.length)[0]
  if (parent) return { own: parent, subdomain: name.slice(0, -parent.domain.length - 1) }
  if (mine.orders?.some((o) => o.domain.toLowerCase() === name)) throw new Error(`The order for ${name} is not paid for or not registered yet. blink_domains_my shows its status.`)
  throw new Error(`${name} is not a domain bought on Blink${held.length ? ` (bought here: ${held.map((d) => d.domain).join(', ')})` : ''}. Add one bought elsewhere with blink_domains_add.`)
}

function buyPage(domain: string, projectId?: string): string {
  return `https://blink.new/settings?${new URLSearchParams({ tab: 'domains', buy: 'true', q: domain, ...(projectId && { projectId }) })}`
}

export const domainTools = {
  blink_domains_list: {
    description: "List a project's custom domains with their state. custom_domain_cost is what adding a new one costs in credits on this plan.",
    inputSchema: z.object({ projectId: z.string() }),
    execute: async ({ projectId }: { projectId: string }) =>
      appRequest(at`/api/project/${projectId}/domains`),
  },
  blink_domains_add: {
    description: 'Add a domain bought outside Blink to a project. Needs the Starter plan or higher. The first call usually answers added: false with a TXT record that proves the domain is yours: have it added at the DNS provider, then call again. For a domain bought on Blink, use blink_domains_connect.',
    inputSchema: z.object({ projectId: z.string(), domain: z.string() }),
    execute: async (input: { projectId: string; domain: string }) => {
      try {
        return await appRequest(at`/api/project/${input.projectId}/domains`, { body: { domain: input.domain } })
      } catch (error) {
        const record = error instanceof ApiError && error.body?.requires_ownership_verification === true ? error.body.verification_record : undefined
        if (!record) throw error
        return { added: false, dns_record: record, next: `Add this record at the DNS provider of ${input.domain}, then call blink_domains_add again. DNS can take a few minutes.` }
      }
    },
  },
  blink_domains_verify: {
    description: 'Trigger DNS verification for a domain',
    inputSchema: z.object({ projectId: z.string(), domainId: z.string().describe('From blink_domains_list') }),
    execute: async (input: { projectId: string; domainId: string }) =>
      appRequest(at`/api/project/${input.projectId}/domains/${input.domainId}`, { method: 'POST', body: {} }),
  },
  blink_domains_search: {
    description: 'Search available domains to buy, with their prices',
    inputSchema: z.object({ query: z.string() }),
    execute: async ({ query }: { query: string }) =>
      appRequest(at`/api/domains/search?q=${query}`),
  },
  blink_domains_remove: {
    description: 'Remove a custom domain from a project',
    inputSchema: z.object({ projectId: z.string(), domainId: z.string().describe('From blink_domains_list') }),
    execute: async (input: { projectId: string; domainId: string }) =>
      appRequest(at`/api/project/${input.projectId}/domains/${input.domainId}`, { method: 'DELETE' }),
  },
  blink_domains_purchase: {
    description: "Get the address of the page on blink.new where a person buys a domain. This tool can't buy: a domain needs its owner's contact details and a card payment. Needs the Starter plan or higher.",
    inputSchema: z.object({
      domain: z.string(),
      projectId: z.string().optional().describe('The project the domain is for'),
    }),
    execute: async (input: { domain: string; projectId?: string }) => {
      const domain = input.domain.trim().toLowerCase()
      return {
        purchased: false,
        buy_page: buyPage(domain, input.projectId),
        next: `Nothing was bought. Give the user buy_page: a person has to fill in the owner's contact details and pay there. Once ${domain} is paid for, connect it with blink_domains_connect.`,
      }
    },
  },
  blink_domains_connect: {
    description: 'Connect a domain bought on Blink, or a subdomain of one, to a project. Blink sets the DNS.',
    inputSchema: z.object({
      projectId: z.string(),
      domain: z.string().describe('The name (example.com), a subdomain (app.example.com), or the id from blink_domains_my'),
      moveFromOtherProject: z.boolean().optional().describe('true takes the domain off the project that uses it now. Ask the user first'),
    }),
    execute: async (input: { projectId: string; domain: string; moveFromOtherProject?: boolean }) => {
      const { projectId } = input
      const mine = await appRequest(at`/api/domains/my?checkConnectedToProjectId=${projectId}`) as MyDomains
      const { own, subdomain } = pickOwnDomain(mine, input.domain)
      // Blink takes the exact hostname off the project that has it; another subdomain of the domain is left alone.
      if (own.connected_to_other_project && (!subdomain || subdomain === 'www') && !input.moveFromOtherProject) {
        throw new Error(`${own.domain} opens another project now, and connecting it here takes it off that one. Nothing was changed. If the user wants that, call again with moveFromOtherProject: true.`)
      }
      return appRequest('/api/domains/connect', { body: { domainId: own.id, projectId, ...(subdomain && { subdomain }) } })
    },
  },
  blink_domains_my: {
    description: 'List the domains bought on Blink, and orders on their way',
    inputSchema: z.object({}),
    execute: async () => appRequest('/api/domains/my'),
  },
}
