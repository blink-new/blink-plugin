import { z } from 'zod'
import { resourcesRequest } from '../lib/api.js'
import { at } from '../shared/api-path.js'

export const phoneTools = {
  blink_phone_list: {
    description: 'List all workspace phone numbers',
    inputSchema: z.object({}),
    execute: async () => resourcesRequest('/api/v1/phone-numbers'),
  },
  blink_phone_buy: {
    description: 'Buy a phone number for AI calling and SMS: the first one available. Charges the first month at once: 25 credits, more in some countries (monthly_credits in the answer). Needs a paid plan.',
    inputSchema: z.object({
      country: z.string().optional().default('US').describe('Country code, e.g. US, GB, CA, AU'),
      areaCode: z.string().optional().describe('Preferred area code, e.g. 415'),
      label: z.string().optional().describe('Label for the number'),
    }),
    // The server sells only an exact number, so one is looked up first.
    execute: async (input: { country?: string; areaCode?: string; label?: string }) => {
      const query = new URLSearchParams({ country: input.country ?? 'US', ...(input.areaCode && { area_code: input.areaCode }) })
      const { numbers } = await resourcesRequest(at`/api/v1/phone-numbers/available?${query}`) as { numbers?: Array<{ phone_number: string; locality?: string; country: string }> }
      const picked = numbers?.[0]
      if (!picked) throw new Error(`No number is available in ${input.country ?? 'US'}${input.areaCode ? ` with area code ${input.areaCode}` : ''}. Nothing was bought. Try another area code or country.`)
      return resourcesRequest('/api/v1/phone-numbers', { body: { phone_number: picked.phone_number, label: input.label, locality: picked.locality, country: picked.country } })
    },
  },
  blink_phone_release: {
    description: 'Release a phone number (permanent, stops billing)',
    inputSchema: z.object({ numberId: z.string() }),
    execute: async ({ numberId }: { numberId: string }) =>
      resourcesRequest(at`/api/v1/phone-numbers/${numberId}`, { method: 'DELETE' }),
  },
}
