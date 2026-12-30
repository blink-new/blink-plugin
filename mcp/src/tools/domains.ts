import { z } from 'zod'
import { appRequest } from '../lib/api.js'
import { confirmed, confirmInput } from '../lib/confirm.js'
import { creditInput, priceFirst, type CreditInput } from '../lib/credits.js'
import { addWithProof } from '../lib/dns-proof.js'
import { askUntil, waitInput } from '../lib/wait-until.js'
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

interface ProjectDomain { id: string; domain: string; status?: string; dns_records?: unknown[] }
interface Check { hostname_status: string; ssl_status: string; message?: string }
export const domainsPath = (projectId: string, ...rest: string[]) => rest.reduce((all, part) => all + at`/${part}`, at`/api/project/${projectId}/domains`)
const loadDomains = async (projectId: string) => ((await appRequest(domainsPath(projectId))) as { domains?: ProjectDomain[] }).domains ?? []
const nameOf = (text: string) => text.trim().toLowerCase().replace(/\.$/, '')

export async function findDomain(projectId: string, asked: string): Promise<ProjectDomain> {
  const all = await loadDomains(projectId)
  const found = all.find((d) => d.id === asked || d.domain === nameOf(asked))
  if (!found) throw new Error(`${asked} is no domain of this project${all.length ? ` (it has ${all.map((d) => d.domain).join(', ')})` : ''}. Add it with blink_domains_add.`)
  return found
}

/** Any answer over HTTPS: the name leads here and the certificate is right. */
const opens = (host: string) => fetch(`https://${host}/`, { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(10_000) }).then(() => true, () => false)

async function checkDomain(projectId: string, d: ProjectDomain, waitSeconds?: number) {
  const answer = await askUntil(async () => {
    const check = await appRequest(domainsPath(projectId, d.id), { method: 'POST', body: {} }) as Check
    return { ...check, serves: check.hostname_status === 'active' && check.ssl_status === 'active' && await opens(d.domain) }
  }, (check) => check.serves, waitSeconds)
  return { id: d.id, domain: d.domain, ...answer, ...(!answer.serves && { dns_records: d.dns_records }) }
}

function buyPage(domain: string, projectId?: string): string {
  return `https://blink.new/settings?${new URLSearchParams({ tab: 'domains', buy: 'true', q: domain, ...(projectId && { projectId }) })}`
}

export const domainTools = {
  blink_domains_list: {
    description: "List a project's custom domains with their state, the DNS records each needs, and where each sends people. dns_issues names a record to delete at the DNS provider because it keeps some visitors away, also when the domain is active: tell the user. custom_domain_cost is what adding a new one costs in credits on this plan.",
    inputSchema: z.object({ projectId: z.string() }),
    execute: async ({ projectId }: { projectId: string }) =>
      appRequest(at`/api/project/${projectId}/domains`),
  },
  blink_domains_add: {
    description: 'Add a domain bought outside Blink to a project. Needs the Starter plan or higher. If it costs credits, the first call only gives the price. Then the answer is usually added: false with a TXT record that proves the domain is yours: have it added at the DNS provider, then call again. Once it is added, blink_domains_set_dns gets its DNS records set. For a domain bought on Blink, use blink_domains_connect.',
    inputSchema: z.object({ projectId: z.string(), domain: z.string(), ...creditInput }),
    execute: async (input: { projectId: string; domain: string } & CreditInput) => {
      const { projectId, domain } = { ...input, domain: nameOf(input.domain) }
      // Adding it again is a check, never a second charge.
      const there = (await loadDomains(projectId)).find((d) => d.domain === domain)
      if (there) return { added: true, ...await checkDomain(projectId, there) }
      const { credits } = await appRequest(`${domainsPath(projectId, 'cost')}?domain=${encodeURIComponent(domain)}`) as { credits?: number }
      return priceFirst(`Adding ${domain}`, credits, input) ?? addWithProof(domainsPath(projectId), { domain }, domain, 'blink_domains_add')
    },
  },
  blink_domains_verify: {
    description: 'Check the DNS and the certificate of a domain. serves: true means https://<domain> opens. Otherwise the answer has the DNS records it needs. dns_issues names a record to delete at the DNS provider because it keeps some visitors away, also when serves is true: tell the user, with the type, name and value.',
    inputSchema: z.object({ projectId: z.string(), domainId: z.string().describe('The name or the id'), ...waitInput('it opens with its certificate') }),
    execute: async (input: { projectId: string; domainId: string; waitSeconds?: number }) =>
      checkDomain(input.projectId, await findDomain(input.projectId, input.domainId), input.waitSeconds),
  },
  blink_domains_set: {
    description: "Change where a project's domain leads. main: true makes it the main address: its other half, with or without www, sends people here; false: both open the site. siteAtWww: true is for a DNS provider that takes no CNAME at the root: the site lives at www, the bare domain sends people there, and the answer has the new DNS records.",
    inputSchema: z.object({ projectId: z.string(), domain: z.string().describe('The name or the id'), main: z.boolean().optional(), siteAtWww: z.boolean().optional() }),
    execute: async (input: { projectId: string; domain: string; main?: boolean; siteAtWww?: boolean }) => {
      if ((input.main === undefined) === (input.siteAtWww === undefined)) throw new Error('Say one thing to change: main or siteAtWww.')
      const { id } = await findDomain(input.projectId, input.domain)
      return appRequest(domainsPath(input.projectId, id), { method: 'PATCH', body: input.main === undefined ? { redirect_to_www: input.siteAtWww } : { main: input.main } })
    },
  },
  blink_domains_search: {
    description: 'Search available domains to buy, with their prices',
    inputSchema: z.object({ query: z.string() }),
    execute: async ({ query }: { query: string }) =>
      appRequest(at`/api/domains/search?q=${query}`),
  },
  blink_domains_remove: {
    description: 'Remove a custom domain from a project. The site no longer opens there.',
    inputSchema: z.object({ projectId: z.string(), domainId: z.string().describe('The name or the id'), ...confirmInput }),
    execute: async (input: { projectId: string; domainId: string; confirm?: boolean }) => {
      const { id, domain } = await findDomain(input.projectId, input.domainId)
      confirmed(`https://${domain} stops opening this site, and adding it again can cost credits.`, input)
      await appRequest(domainsPath(input.projectId, id), { method: 'DELETE' })
      return { removed: true, id, domain }
    },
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
