import { z } from 'zod'
import { appRequest } from '../lib/api.js'
import { confirmed, confirmInput } from '../lib/confirm.js'
import { creditInput, priceFirst, type CreditInput } from '../lib/credits.js'
import { domainOfAddress, emailPath, emailRecords, loadEmailDomains, pickEmailDomain, pickSender, sameDomain, type EmailDomain } from '../lib/email-domains.js'
import { PRO_PLANS } from '../lib/plans.js'
import { askUntil, waitInput } from '../lib/wait-until.js'

const projectId = z.string()
const domain = z.string().describe('The name or the id')
const purpose = z.enum(['auth', 'notifications', 'billing', 'transactional', 'marketing']).optional().describe('What it is for, as a note')

interface Checked { verified: boolean; status: string; reason?: string | null }
async function check(project: string, d: EmailDomain, waitSeconds?: number) {
  const answer = await askUntil(() => appRequest(emailPath(project, 'email-domains', d.id, 'verify'), { method: 'POST' }) as Promise<Checked>, (now) => now.verified, waitSeconds, 15_000)
  return { id: d.id, domain: d.domain, ...answer, ...(!answer.verified && { records: await emailRecords(project, d) }) }
}

interface AddDomain extends CreditInput { projectId: string; domain: string; fromAddress: string; fromName?: string; ownBounceAddress?: boolean }
interface SenderInput extends CreditInput { projectId: string; action: 'add' | 'set' | 'remove'; address: string; name?: string; purpose?: string; makeDefault?: boolean }

async function addSender(input: SenderInput) {
  const all = await loadEmailDomains(input.projectId)
  const d = domainOfAddress(all.domains, input.address)
  const cost = all.next_sender_cost
  return priceFirst(`Adding ${input.address}`, cost, input) ?? appRequest(emailPath(input.projectId, 'email-domains', d.id, 'senders'), {
    body: { fromAddress: input.address, ...(input.name && { fromName: input.name }), ...(input.purpose && { purpose: input.purpose }), isDefault: !!input.makeDefault, expectedCost: cost },
  })
}

async function changeSender(input: SenderInput) {
  const { domain: d, sender } = pickSender((await loadEmailDomains(input.projectId)).domains, input.address)
  const path = emailPath(input.projectId, 'email-domains', d.id, 'senders', sender.id)
  if (input.action === 'remove') {
    confirmed(`Nothing can be sent from ${sender.from_address} any more.`, input)
    await appRequest(path, { method: 'DELETE' })
    return { removed: true, address: sender.from_address }
  }
  if (input.name === undefined && !input.purpose && !input.makeDefault) throw new Error('Say what to change: name, purpose or makeDefault.')
  return appRequest(path, { method: 'PATCH', body: { ...(input.name !== undefined && { fromName: input.name }), ...(input.purpose && { purpose: input.purpose }), ...(input.makeDefault && { isDefault: true }) } })
}

const SENT_FIELDS = ['id', 'sent_at', 'recipient', 'subject', 'sender', 'kind', 'status', 'reason', 'detail'] as const
type SentField = (typeof SENT_FIELDS)[number]

export const emailTools = {
  blink_email_domains: {
    description: "The domains a project's emails can come from, with state and senders, and what one more domain or sender costs in credits. With domain: its DNS records too, and which of them were found. This is about email only; the site's address is blink_domains_list.",
    inputSchema: z.strictObject({ projectId, domain: domain.optional() }),
    execute: async (input: { projectId: string; domain?: string }) => {
      const all = await loadEmailDomains(input.projectId)
      if (!input.domain) return all
      const d = pickEmailDomain(all.domains, input.domain)
      return { ...d, records: await emailRecords(input.projectId, d) }
    },
  },
  blink_email_domain_add: {
    description: `Send a project's emails from the user's own domain. If it costs credits, the first call only gives the price. The answer has the DNS records to add, by hand or with blink_domains_set_dns; for a domain bought on Blink they are set already. Then call blink_email_domain_verify. Needs ${PRO_PLANS}.`,
    inputSchema: z.strictObject({
      projectId, domain: z.string(), fromAddress: z.string().describe('The first sender, such as hello@example.com'), fromName: z.string().optional().describe('The name people see beside it'),
      ownBounceAddress: z.boolean().optional().describe('Bounces come back to the domain too: two more DNS records'), ...creditInput,
    }),
    execute: async (input: AddDomain) => {
      const { domains, availableInWorkspace, next_domain_cost: cost } = await loadEmailDomains(input.projectId)
      const there = domains.find(sameDomain(input.domain))
      if (there) return check(input.projectId, there)
      if (availableInWorkspace?.some(sameDomain(input.domain))) throw new Error(`Another project of this workspace has set up ${input.domain}, so nothing was added. Use that one: blink_email_domain_set with use: true.`)
      const price = priceFirst(`Adding ${input.domain} for email`, cost, input)
      if (price) return price
      const added = await appRequest(emailPath(input.projectId, 'email-domains'), {
        body: { domain: input.domain, fromAddress: input.fromAddress, ...(input.fromName && { fromName: input.fromName }), mailFromEnabled: !!input.ownBounceAddress, expectedCost: cost },
      }) as { id: string; autoPublished?: boolean }
      const d = pickEmailDomain((await loadEmailDomains(input.projectId)).domains, added.id)
      return { added: true, id: d.id, domain: d.domain, status: d.status, records_set_by_blink: !!added.autoPublished, records: await emailRecords(input.projectId, d) }
    },
  },
  blink_email_domain_verify: {
    description: 'Look for the DNS records of an email domain. verified: true means emails can come from it. DNS can take a few hours.',
    inputSchema: z.strictObject({ projectId, domain, ...waitInput('it is verified') }),
    execute: async (input: { projectId: string; domain: string; waitSeconds?: number }) =>
      check(input.projectId, pickEmailDomain((await loadEmailDomains(input.projectId)).domains, input.domain), input.waitSeconds),
  },
  blink_email_domain_set: {
    description: 'use: true lets this project send from a domain that another project of the workspace has set up. showMainDomain: people see mail.example.com as example.com.',
    inputSchema: z.strictObject({ projectId, domain, use: z.literal(true).optional(), showMainDomain: z.boolean().optional() }),
    execute: async (input: { projectId: string; domain: string; use?: true; showMainDomain?: boolean }) => {
      if (!input.use && input.showMainDomain === undefined) throw new Error('Say what to change: use or showMainDomain.')
      const all = await loadEmailDomains(input.projectId)
      const d = pickEmailDomain(input.use ? [...all.domains, ...all.availableInWorkspace] : all.domains, input.domain)
      if (input.use) await appRequest(emailPath(input.projectId, 'email-domains', d.id, 'enable'), { method: 'POST' })
      if (input.showMainDomain !== undefined) await appRequest(emailPath(input.projectId, 'email-domains', d.id), { method: 'PATCH', body: { displayAsRoot: input.showMainDomain } })
      return { saved: true, id: d.id, domain: d.domain }
    },
  },
  blink_email_domain_remove: {
    description: 'Stop sending from a domain in this project. Other projects that use it go on.',
    inputSchema: z.strictObject({ projectId, domain, ...confirmInput }),
    execute: async (input: { projectId: string; domain: string; confirm?: boolean }) => {
      const d = pickEmailDomain((await loadEmailDomains(input.projectId)).domains, input.domain)
      confirmed(`Emails of ${input.projectId} no longer come from ${d.domain}.`, input)
      await appRequest(emailPath(input.projectId, 'email-domains', d.id), { method: 'DELETE' })
      return { removed: true, id: d.id, domain: d.domain }
    },
  },
  blink_email_sender: {
    description: "Add, change or remove an address the project sends from, on one of its email domains. Sign-in emails and the project's own come from the default one. If adding costs credits, the first call only gives the price.",
    inputSchema: z.strictObject({ projectId, action: z.enum(['add', 'set', 'remove']), address: z.string(), name: z.string().optional().describe('The name people see beside it'), purpose, makeDefault: z.boolean().optional(), ...creditInput }),
    execute: async (input: SenderInput) => (input.action === 'add' ? addSender(input) : changeSender(input)),
  },
  blink_email_sent: {
    description: `The emails the project sent in the last 30 days and what became of each, newest first. Never their text: Blink doesn't keep it. Addresses and subjects are those of the app's users, so they come only when named in fields. next goes into after for the next page.`,
    inputSchema: z.strictObject({
      projectId, search: z.string().optional().describe('In the address or the subject'), problemsOnly: z.boolean().optional().describe('Only those that did not arrive'),
      fields: z.array(z.enum(SENT_FIELDS)).min(1).optional().default(['id', 'sent_at', 'kind', 'status', 'reason']), limit: z.number().int().min(1).max(100).optional().default(20), after: z.string().optional(),
    }),
    execute: async (input: { projectId: string; search?: string; problemsOnly?: boolean; fields: SentField[]; limit: number; after?: string }) => {
      const query = new URLSearchParams({ limit: String(input.limit), ...(input.search && { search: input.search }), ...(input.problemsOnly && { problems: '1' }), ...(input.after && { after: input.after }) })
      const page = await appRequest(`${emailPath(input.projectId, 'sent-emails')}?${query}`) as { emails: Record<SentField, unknown>[]; next: string | null; days: number }
      return { emails: page.emails.map((one) => Object.fromEntries(input.fields.map((name) => [name, one[name]]))), next: page.next, days: page.days }
    },
  },
}
