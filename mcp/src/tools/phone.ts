import { z } from 'zod'
import { resourcesRequest } from '../lib/api.js'
import { confirmed, confirmInput } from '../lib/confirm.js'
import { at } from '../shared/api-path.js'

export const phoneTools = {
  blink_phone_list: {
    description: 'List all workspace phone numbers',
    inputSchema: z.strictObject({}),
    execute: async () => resourcesRequest('/api/v1/phone-numbers'),
  },
  blink_phone_search: {
    description: 'Numbers that can be bought in a country, with what one costs a month in credits. Buys nothing.',
    inputSchema: z.strictObject({
      country: z.string().optional().default('US').describe('Country code, e.g. US, GB, CA, AU'),
      areaCode: z.string().optional().describe('Area code, e.g. 415'),
      contains: z.string().optional().describe('Digits it should have, e.g. 2665'),
    }),
    execute: async (input: { country?: string; areaCode?: string; contains?: string }) =>
      resourcesRequest(`/api/v1/phone-numbers/available?${new URLSearchParams({ country: input.country ?? 'US', ...(input.areaCode && { area_code: input.areaCode }), ...(input.contains && { contains: input.contains }) })}`),
  },
  blink_phone_label: {
    description: 'Name a phone number, or take its name away with an empty label',
    inputSchema: z.strictObject({ numberId: z.string(), label: z.string() }),
    execute: async ({ numberId, label }: { numberId: string; label: string }) => resourcesRequest(at`/api/v1/phone-numbers/${numberId}`, { method: 'PATCH', body: { label } }),
  },
  blink_phone_buy: {
    description: 'Buy a phone number for AI calling and SMS: the one you name from blink_phone_search, or the first one available. Charges the first month at once: 25 credits, more in some countries (monthly_credits in the answer). Needs a paid plan.',
    inputSchema: z.strictObject({
      country: z.string().optional().default('US').describe('Country code, e.g. US, GB, CA, AU'),
      areaCode: z.string().optional().describe('Preferred area code, e.g. 415'),
      label: z.string().optional().describe('Label for the number'),
      phoneNumber: z.string().optional().describe('Exactly this one, such as +14155550100, from blink_phone_search with the same country and area code'),
    }),
    // The server sells only an exact number, so one is looked up first.
    execute: async (input: { country?: string; areaCode?: string; label?: string; phoneNumber?: string }) => {
      const query = new URLSearchParams({ country: input.country ?? 'US', ...(input.areaCode && { area_code: input.areaCode }) })
      const { numbers } = await resourcesRequest(at`/api/v1/phone-numbers/available?${query}`) as { numbers?: Array<{ phone_number: string; locality?: string; country: string }> }
      const picked = input.phoneNumber ? numbers?.find((one) => one.phone_number === input.phoneNumber) ?? { phone_number: input.phoneNumber, country: input.country ?? 'US' } : numbers?.[0]
      if (!picked) throw new Error(`No number is available in ${input.country ?? 'US'}${input.areaCode ? ` with area code ${input.areaCode}` : ''}. Nothing was bought. Try another area code or country.`)
      return resourcesRequest('/api/v1/phone-numbers', { body: { phone_number: picked.phone_number, label: input.label, locality: picked.locality, country: picked.country } })
    },
  },
  blink_phone_release: {
    description: 'Release a phone number. It is gone for good and costs nothing more.',
    inputSchema: z.strictObject({ numberId: z.string(), ...confirmInput }),
    execute: async (input: { numberId: string; confirm?: boolean }) => {
      confirmed(`This gives phone number ${input.numberId} back for good: nobody can call or text you on it any more, and it can't be bought again.`, input)
      return resourcesRequest(at`/api/v1/phone-numbers/${input.numberId}`, { method: 'DELETE' })
    },
  },
}
