import { appRequest } from './api.js'
import { at } from '../shared/api-path.js'

export interface Sender { id: string; from_address: string; from_name: string; purpose?: string | null; is_default: boolean }
export interface EmailDomain { id: string; domain: string; status: string; dkim_status: string; mail_from_status: string; registered_domain?: string; senders?: Sender[] }
export interface EmailDomains { domains: EmailDomain[]; availableInWorkspace: EmailDomain[]; next_domain_cost?: number; next_sender_cost?: number }

export const emailPath = (projectId: string, ...rest: string[]) => rest.reduce((all, part) => all + at`/${part}`, at`/api/project/${projectId}`)
export const loadEmailDomains = (projectId: string) => appRequest(emailPath(projectId, 'email-domains')) as Promise<EmailDomains>

const names = (all: EmailDomain[]) => (all.length ? ` (it has ${all.map((d) => d.domain).join(', ')})` : '')
export const sameDomain = (asked: string) => (d: EmailDomain) => d.id === asked || d.domain === asked.trim().toLowerCase()

export function pickEmailDomain(all: EmailDomain[], asked: string): EmailDomain {
  const found = all.find(sameDomain(asked))
  if (!found) throw new Error(`${asked} is no email domain of this project${names(all)}. Add it with blink_email_domain_add.`)
  return found
}

export function pickSender(all: EmailDomain[], asked: string): { domain: EmailDomain; sender: Sender } {
  const address = asked.trim().toLowerCase()
  for (const domain of all) {
    const sender = domain.senders?.find((s) => s.id === asked || s.from_address.toLowerCase() === address)
    if (sender) return { domain, sender }
  }
  throw new Error(`${asked} is no sender of this project. blink_email_domains lists them.`)
}

/** The domain an address belongs to: itself or the nearest one above it. */
export function domainOfAddress(all: EmailDomain[], address: string): EmailDomain {
  const host = address.trim().toLowerCase().split('@')[1] ?? ''
  const found = all.filter((d) => host === d.domain || host.endsWith(`.${d.domain}`)).sort((a, b) => b.domain.length - a.domain.length)[0]
  if (!found) throw new Error(`${address} is on no email domain of this project${names(all)}. Add its domain with blink_email_domain_add.`)
  return found
}

interface Wire { type: string; host: string; value: string; priority?: number }
type State = 'found' | 'missing' | 'waiting' | 'optional'

/** DNS providers add the domain to a name themselves, so a full name would end up with it twice. */
function shortName(host: string, zone: string): string {
  const name = host.replace(/\.$/, '').toLowerCase()
  if (name === zone.toLowerCase()) return '@'
  return name.endsWith(`.${zone.toLowerCase()}`) ? name.slice(0, -zone.length - 1) : name
}
const seen = (status: string): State => (status === 'success' ? 'found' : status === 'failed' ? 'missing' : 'waiting')

export async function emailRecords(projectId: string, d: EmailDomain) {
  const { dnsRecords } = await appRequest(emailPath(projectId, 'email-domains', d.id, 'dns-records')) as { dnsRecords?: { dkim?: Wire[]; mail_from?: { mx?: Wire; spf?: Wire } | null; dmarc?: Wire } | null }
  const as = (state: State) => ({ type, host, value, priority }: Wire) => ({ type, name: shortName(host, d.registered_domain ?? d.domain), host, value, ...(priority !== undefined && { priority }), state })
  const { mx, spf } = dnsRecords?.mail_from ?? {}
  return [
    ...(dnsRecords?.dkim ?? []).map(as(seen(d.dkim_status))),
    ...[mx, spf].filter((r): r is Wire => !!r).map(as(seen(d.mail_from_status))),
    ...(dnsRecords?.dmarc ? [as('optional')(dnsRecords.dmarc)] : []),
  ]
}
