import { z } from 'zod'
import { appRequest, ToolRefusal } from '../lib/api.js'
import { confirmed, confirmInput } from '../lib/confirm.js'
import { ownedDomain, pathOf, type OwnedDomain } from '../lib/owned-domain.js'

/** auto-engineer `DnsRecord`. `name` is '' for the domain itself, shown as @. */
interface DnsRecord { type: string; name: string; value: string; priority?: number; port?: number; weight?: number; managed?: boolean }
interface Change extends Pick<DnsRecord, 'type' | 'name' | 'priority' | 'port' | 'weight'> { domain: string; action: 'add' | 'update' | 'delete'; value?: string; oldValue?: string; confirm?: boolean }
const NUMBERS = ['priority', 'port', 'weight'] as const

const bare = (name: string): string => (name.trim() === '@' ? '' : name.trim().toLowerCase())
const shown = ({ type, name, value, priority }: DnsRecord): string => `${type} ${name || '@'} ${priority === undefined ? '' : `${priority} `}${value}`
const numbersOf = (from: Partial<DnsRecord>) => Object.fromEntries(NUMBERS.flatMap((key) => (from[key] === undefined ? [] : [[key, from[key]]])))
const dnsOf = (own: OwnedDomain): string => `${pathOf(own)}/dns`
const recordsOf = async (own: OwnedDomain): Promise<DnsRecord[]> => (await appRequest(dnsOf(own)) as { records?: DnsRecord[] })?.records ?? []

/** The one record that is meant. Several of a name and type are normal (MX, TXT), so then the value has to say which. */
async function pick(own: OwnedDomain, { type, name }: Change, value?: string): Promise<DnsRecord> {
  const fits = (await recordsOf(own)).filter((r) => r.type === type && r.name === bare(name) && (value === undefined || r.value === value))
  if (fits.length === 1) return fits[0]
  if (fits.length === 0) throw new ToolRefusal('RECORD_NOT_FOUND', `${own.domain} has no such record. Nothing was changed.`, 'blink_domains_dns_list shows them all.')
  throw new ToolRefusal('RECORD_AMBIGUOUS', `${own.domain} has ${fits.length} records like that. Nothing was changed.`, `Say which one by its value now: ${fits.map((r) => r.value).join(' | ')}`)
}

function valueOf({ value, action }: Change): string {
  if (value) return value
  throw new ToolRefusal('VALUE_NEEDED', `To ${action} a record, say its value. Nothing was changed.`, 'Call this tool again with value.')
}

const CHANGES = {
  async add(own: OwnedDomain, input: Change) {
    const added = { type: input.type, name: bare(input.name), value: valueOf(input), ...numbersOf(input) }
    await appRequest(dnsOf(own), { body: added })
    return { added }
  },
  /** Both are said, so a wrong change can be put back. */
  async update(own: OwnedDomain, input: Change) {
    const value = valueOf(input), old = await pick(own, input, input.oldValue)
    const next = { type: old.type, name: old.name, value, ...numbersOf(old), ...numbersOf(input) }
    await appRequest(dnsOf(own), { method: 'PUT', body: { ...next, oldType: old.type, oldName: old.name, oldValue: old.value, oldPriority: old.priority, oldPort: old.port, oldWeight: old.weight } })
    return { from: old, to: next }
  },
  async delete(own: OwnedDomain, input: Change) {
    const old = await pick(own, input, input.oldValue ?? input.value)
    confirmed(`This deletes ${shown(old)} from ${own.domain}.`, input)
    const which = new URLSearchParams({ type: old.type, name: old.name, value: old.value })
    for (const [key, value] of Object.entries(numbersOf(old))) which.set(key, String(value))
    await appRequest(`${dnsOf(own)}?${which}`, { method: 'DELETE' })
    return { deleted: old }
  },
}

export const domainDnsTools = {
  blink_domains_dns_list: {
    description: 'The DNS records of a domain bought on Blink or moved here. The name of the domain itself is empty. managed: true is one Blink set.',
    inputSchema: z.strictObject({ domain: z.string() }),
    execute: async ({ domain }: { domain: string }) => {
      const own = await ownedDomain(domain)
      return { domain: own.domain, records: await recordsOf(own) }
    },
  },
  blink_domains_dns_change: {
    description: 'Add, update or delete one DNS record of a domain bought on Blink or moved here. A wrong one can take the site or its mail down, so look at blink_domains_dns_list first and tell the user what you change.',
    inputSchema: z.strictObject({
      domain: z.string(),
      action: z.enum(['add', 'update', 'delete']),
      type: z.enum(['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'SRV']),
      name: z.string().describe('What stands before the domain, such as www, or @ for the domain itself'),
      value: z.string().optional().describe('add, update: the new value'),
      oldValue: z.string().optional().describe('update, delete: its value now, when several have this type and name'),
      priority: z.number().int().min(0).max(65535).optional().describe('MX and SRV'),
      port: z.number().int().min(0).max(65535).optional().describe('SRV'),
      weight: z.number().int().min(0).max(65535).optional().describe('SRV'),
      ...confirmInput,
    }),
    execute: async (input: Change) => {
      const own = await ownedDomain(input.domain)
      return { domain: own.domain, ...await CHANGES[input.action](own, input), next: 'Other computers see it within a few minutes.' }
    },
  },
}
