import { z } from 'zod'
import { appRequest } from '../lib/api.js'
import { CONSOLE_URL } from '../lib/console.js'
import { ownedDomain, pathOf } from '../lib/owned-domain.js'

const PAGE = `${CONSOLE_URL}/domain-contact`
/** Each input and the field of auto-engineer's `/api/domains/contact` it is. */
const FIELDS = {
  firstName: 'first_name', lastName: 'last_name', company: 'org_name', email: 'email', phone: 'phone', country: 'country',
  address1: 'address1', address2: 'address2', city: 'city', state: 'state', postalCode: 'postal_code',
} as const
type Contact = Partial<Record<keyof typeof FIELDS, string>>
const text = z.string().optional()

export const domainContactTools = {
  blink_domains_contact: {
    description: `Who this workspace's domains are registered to. Without a field: whether a contact is saved. With all fields: saves it, for every domain bought or moved here from then on. Once one is saved, only the user can replace it, on that page. Never make one up: the registrar checks the email, and a wrong owner can lose the domain. The user can also type it in at ${PAGE}`,
    inputSchema: z.strictObject({
      firstName: text, lastName: text, company: text.describe('Only when a company owns the domains'), email: text.describe('One the registrar can reach'),
      phone: text.describe('With country code: +1 555 123 4567'), country: text.describe('Two letters: US, DE'), address1: text.describe('Street and number'), address2: text,
      city: text, state: text.describe('State or province'), postalCode: text,
    }),
    execute: async (input: Contact) => {
      const given = Object.entries(FIELDS).flatMap(([name, field]) => { const value = input[name as keyof Contact]; return value === undefined ? [] : [[field, value]] })
      if (given.length) return appRequest('/api/domains/contact', { method: 'PUT', body: Object.fromEntries(given) })
      const view = await appRequest('/api/domains/contact') as { saved?: boolean }
      return view.saved ? view : { ...view, next: `Ask the user who the domains belong to and call this tool with it, or give them ${PAGE} to type it in.` }
    },
  },
  blink_domains_owner: {
    description: "The registrar's check of a domain's owner. Within 15 days of buying a domain, its owner has to open the link in an email of the registrar, or the domain goes offline. Shows whether that happened, sends the email again, or changes the address.",
    inputSchema: z.strictObject({
      domain: z.string(),
      resend: z.boolean().optional().describe("true: the registrar sends its email again"),
      newEmail: z.string().optional().describe("Another address for the owner. Only the user can change it, on a page: the answer has the link"),
    }),
    execute: async ({ domain, resend, newEmail }: { domain: string; resend?: boolean; newEmail?: string }) => {
      const own = await ownedDomain(domain)
      if (newEmail) return appRequest(`${pathOf(own)}/registrant-email`, { method: 'PUT', body: { email: newEmail } })
      return appRequest(`${pathOf(own)}/verify`, resend ? { method: 'POST' } : {})
    },
  },
}
