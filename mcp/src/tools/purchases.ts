import { z } from 'zod'
import { appRequest, ToolRefusal } from '../lib/api.js'
import { plainName } from '../lib/owned-domain.js'
import { at } from '../shared/api-path.js'

interface Row { id: string; domain: string; status: string }
type Mine = Partial<Record<'domains' | 'orders' | 'transfers', Row[]>>

const named = (rows: Row[] | undefined, name: string): Row | undefined => rows?.find((row) => row.domain.toLowerCase() === name)
const WAITING = 'blink_purchases shows a purchase that waits for a person.'

async function cancelOrder(name: string, order: Row | undefined) {
  if (!order) throw new ToolRefusal('ORDER_NOT_FOUND', `There is no unpaid order for ${name}. Nothing was changed.`, WAITING)
  if (order.status !== 'pending') throw new ToolRefusal('ORDER_PAID', `${name} is paid, and its order is with the registry. It can't be called off any more.`, 'Call this tool without cancel to see how far it is.')
  await appRequest(at`/api/domains/orders/${order.id}`, { method: 'DELETE' })
  return { domain: name, cancelled: true }
}

/** What is still on its way, or was bought without a browser. */
export const purchaseTools = {
  blink_domains_order: {
    description: 'How far an order or a transfer of a domain is: asks the registry now. An order in review can take days, a transfer 5 to 7. Or calls off an order that is not paid yet.',
    inputSchema: z.strictObject({ domain: z.string(), cancel: z.boolean().optional().describe('true: call off an order that is not paid') }),
    execute: async ({ domain, cancel }: { domain: string; cancel?: boolean }) => {
      const name = plainName(domain), { domains, orders, transfers } = await appRequest('/api/domains/my') as Mine
      const order = named(orders, name), moving = named(transfers, name), here = named(domains, name)
      if (cancel) return cancelOrder(name, order)
      if (order?.status === 'pending') return { domain: name, status: 'pending', message: 'Not paid yet' }
      if (order) return appRequest(at`/api/domains/orders/${order.id}/recheck`, { method: 'POST' })
      if (moving) return appRequest(at`/api/domains/transfer/${moving.id}/recheck`, { method: 'POST' })
      if (here) return { domain: name, status: here.status }
      throw new ToolRefusal('ORDER_NOT_FOUND', `Nothing of ${name} is on its way in this workspace.`, WAITING)
    },
  },
  blink_purchases: {
    description: 'What this workspace bought without a browser, and what each purchase waits for. Or calls off one that still waits for a person.',
    inputSchema: z.strictObject({ cancelId: z.string().optional().describe('The id of a purchase to call off') }),
    execute: async ({ cancelId }: { cancelId?: string }) =>
      cancelId === undefined ? appRequest('/api/v1/purchases') : appRequest(at`/api/v1/purchases/${cancelId}`, { method: 'DELETE' }),
  },
}
