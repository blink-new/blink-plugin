import { z } from 'zod'
import { appRequest } from '../lib/api.js'
import { emailPath, emailRecords, loadEmailDomains, pickEmailDomain } from '../lib/email-domains.js'
import { domainsPath, findDomain } from './domains.js'

interface DnsSetup { done: boolean; domain: string; how?: 'blink' | 'by_hand'; provider?: string | null }

/** Its one link for a person arrives as a refusal with `needs_person`, which index.ts turns into the answer. */
const ask = (setupPath: string) => appRequest(setupPath, { method: 'POST' }) as Promise<DnsSetup>

const NEXT = {
  blink: 'This domain was bought on Blink, which sets its DNS records by itself. Verify it in a few minutes.',
  by_hand: 'The DNS provider takes no sign-in for this. Give the user dns_records to add there, then verify the domain.',
}

export const dnsSetupTools = {
  blink_domains_set_dns: {
    description: "Get the DNS records of a domain added: Blink finds out who runs its DNS (GoDaddy, Cloudflare, ...), and where a person can sign in there and let it add them, the answer is one link for the user. Otherwise it has the records to add by hand. forEmail: true is for a domain the project sends emails from. Changes nothing by itself, so calling it again is safe.",
    inputSchema: z.strictObject({ projectId: z.string(), domain: z.string().describe('The name or the id'), forEmail: z.boolean().optional() }),
    execute: async ({ projectId, domain, forEmail }: { projectId: string; domain: string; forEmail?: boolean }) => {
      const verify = forEmail ? 'blink_email_domain_verify' : 'blink_domains_verify'
      const mail = forEmail ? pickEmailDomain((await loadEmailDomains(projectId)).domains, domain) : undefined
      const site = mail ? undefined : await findDomain(projectId, domain)
      const answer = await ask(mail ? emailPath(projectId, 'email-domains', mail.id, 'dns-setup') : domainsPath(projectId, site!.id, 'dns-setup'))
      if (answer.done || !answer.how) return { ...answer, next: `The records are there. Call ${verify}.` }
      if (answer.how === 'blink') return { ...answer, next: NEXT.blink }
      return { ...answer, dns_records: mail ? await emailRecords(projectId, mail) : site?.dns_records ?? [], next: `${NEXT.by_hand} (${verify})` }
    },
  },
}
