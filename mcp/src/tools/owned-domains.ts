import { readFile } from 'node:fs/promises'
import { z } from 'zod'
import { appRequest, ToolRefusal } from '../lib/api.js'
import { buyDomain } from '../lib/domain-purchase.js'
import { day, ownedDomain, pathOf } from '../lib/owned-domain.js'
import { fileToSend } from '../lib/project-folder.js'
import { purchaseInput, type PurchaseInput } from '../lib/purchase.js'
import { domainContactTools } from './domain-contact.js'
import { domainDnsTools } from './domain-dns.js'
import { domainTools } from './domains.js'
import { purchaseTools } from './purchases.js'

const autoRenewInput = z.boolean().optional().describe('Renew it every year on the card on file. On when left out')
const whoisPrivacyInput = z.boolean().optional().describe('Keep the owner out of the public WHOIS, at no charge. On when left out')
/** Both are on unless they are switched off, as on the page. */
const switches = ({ autoRenew = true, whoisPrivacy = true }: Switches) => ({ auto_renew: autoRenew, ...(!whoisPrivacy && { whois_privacy: false }) })
interface Switches { autoRenew?: boolean; whoisPrivacy?: boolean }
const TWICE = 'The first call only gives the price. If a call ends without an answer, repeat it with the same input: it never buys twice.'

/** The domain is bought by now, so a project it could not be connected to never reads as a failed purchase. */
async function connected(domain: string, projectId: string): Promise<{ connected: boolean; why?: string }> {
  try {
    await domainTools.blink_domains_connect.execute({ projectId, domain })
    return { connected: true }
  } catch (error) {
    return { connected: false, why: `${(error as Error).message} Try again with blink_domains_connect.` }
  }
}

/** One short line. Anything else in the file is something other than a transfer code, and is not sent anywhere. */
async function transferCode(input: { authCode?: string; authCodeFile?: string }): Promise<string> {
  const text = input.authCodeFile ? await readFile(await fileToSend(input.authCodeFile), 'utf8') : input.authCode ?? ''
  const code = text.trim()
  if (code && code.length <= 100 && !/\s/.test(code)) return code
  throw new ToolRefusal('TRANSFER_CODE_NEEDED', `${input.authCodeFile ? `${input.authCodeFile} holds no transfer code.` : 'Moving a domain needs its transfer code.'} Nothing was bought.`, 'The user gets it at the current registrar, where it is also called EPP or authorization code. Best saved in a file of the project and given as authCodeFile, so it stays out of the chat.')
}

export const ownedDomainTools = {
  blink_domains_purchase: {
    description: `Buy a domain with the card on file. ${TWICE} The card is charged only when the registry has issued the domain. The first time, the answer may be a link where a person types in who the domain belongs to, or pays. Needs the Starter plan or higher.`,
    inputSchema: z.strictObject({
      domain: z.string(),
      years: z.number().int().min(1).max(10).optional().describe('1 when left out'),
      autoRenew: autoRenewInput,
      whoisPrivacy: whoisPrivacyInput,
      projectId: z.string().optional().describe('The project to connect it to once it is registered'),
      ...purchaseInput,
    }),
    execute: async (input: PurchaseInput & Switches & { domain: string; years?: number; projectId?: string }) => {
      const { domain, projectId } = input
      const answer = await buyDomain({ action: 'buy', domain, years: input.years ?? 1, ...switches(input), ...(projectId && { project_id: projectId }) }, input)
      return projectId && answer.bought ? { ...answer, ...await connected(domain, projectId) } : answer
    },
  },
  blink_domains_renew: {
    description: `Pay one more year for a domain now. With auto-renew on this is not needed: it is renewed by itself. ${TWICE}`,
    inputSchema: z.strictObject({ domain: z.string(), again: z.string().regex(/^\d{4}-\d{2}-\d{2}/).optional().describe('Only when the user wants yet another year for a domain that was renewed today: the date it is paid until now, such as 2028-03-14, from blink_domains_my. The renewal moves that date, so the same call counts once'), ...purchaseInput }),
    execute: async (input: PurchaseInput & { domain: string; again?: string }) => buyDomain({ action: 'renew', domain: input.domain, ...(input.again && { again: input.again.slice(0, 10) }) }, input),
  },
  blink_domains_auto_renew: {
    description: 'Renew a domain every year on the card on file, or stop that',
    inputSchema: z.strictObject({ domain: z.string(), on: z.boolean() }),
    execute: async ({ domain, on }: { domain: string; on: boolean }) => {
      const own = await ownedDomain(domain)
      await appRequest(pathOf(own), { method: 'PATCH', body: { auto_renew: on } })
      return { domain: own.domain, autoRenew: on, paidUntil: day(own.expiration_date) }
    },
  },
  blink_domains_transfer_in: {
    description: `Move a domain bought elsewhere to Blink, with its DNS records and one more year. ${TWICE} Before the second call the user unlocks the domain at its current registrar and gets the transfer code there. It takes 5 to 7 days.`,
    inputSchema: z.strictObject({
      domain: z.string(),
      authCodeFile: z.string().optional().describe('A file of the project that holds only the transfer code. Delete it afterwards'),
      authCode: z.string().optional().describe('The transfer code, only when the user already wrote it in the chat'),
      autoRenew: autoRenewInput,
      whoisPrivacy: whoisPrivacyInput,
      ...purchaseInput,
    }),
    execute: async (input: PurchaseInput & Switches & { domain: string; authCode?: string; authCodeFile?: string }) => {
      const secret = input.confirm ? { auth_code: await transferCode(input) } : undefined
      const { bought, ...answer } = await buyDomain({ action: 'transfer_in', domain: input.domain, ...switches(input) }, input, secret)
      return bought ? { started: true, ...answer, next: 'The transfer usually takes 5 to 7 days. The user gets an email when the domain is here.' } : { started: false, ...answer }
    },
  },
  blink_domains_transfer_out: {
    description: "Start moving a domain to another registrar: unlocks it for 15 days and emails its transfer code to the domain's owner. The code is never in the answer. For 30 days after the owner's address changed, or after the domain came here, the user asks for it on a page: the answer has the link.",
    inputSchema: z.strictObject({ domain: z.string() }),
    execute: async ({ domain }: { domain: string }) => {
      const own = await ownedDomain(domain)
      const sent = await appRequest(`${pathOf(own)}/transfer`, { body: { action: 'request_auth_code' } }) as { success?: boolean; message?: string }
      if (sent?.success !== true) throw new Error(sent?.message ?? 'The registrar sent no code. Try again in a few minutes.')
      return { domain: own.domain, code_sent_to_owner: true, next: "The transfer code is in the inbox of the domain's owner. The user gives it to the new registrar." }
    },
  },
  ...domainContactTools,
  ...domainDnsTools,
  ...purchaseTools,
}
