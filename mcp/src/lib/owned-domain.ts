import { appRequest, ToolRefusal } from './api.js'
import { at } from '../shared/api-path.js'

/** A domain bought on Blink or moved here, as `GET /api/domains/my` lists it. */
export interface OwnedDomain { id: string; domain: string; status?: string; expiration_date?: string | null; auto_renew?: boolean; registrant_verification_status?: string | null }

export const plainName = (name: string): string => name.trim().toLowerCase().replace(/\.$/, '')

/** By its name or its id. Only one that is registered: an order on its way has nothing to change yet. */
export async function ownedDomain(asked: string): Promise<OwnedDomain> {
  const { domains = [], orders = [] } = await appRequest('/api/domains/my') as { domains?: OwnedDomain[]; orders?: OwnedDomain[] }
  const name = plainName(asked)
  const found = domains.find((d) => d.id === asked || d.domain.toLowerCase() === name)
  if (found) return found
  if (orders.some((o) => o.domain.toLowerCase() === name)) throw new ToolRefusal('DOMAIN_NOT_REGISTERED', `${name} is not registered yet, so nothing was changed.`, 'blink_domains_order shows how far it is.')
  throw new ToolRefusal('DOMAIN_NOT_FOUND', `${name} is not a domain of this workspace${domains.length ? ` (it has ${domains.map((d) => d.domain).join(', ')})` : ''}. Nothing was changed.`, 'A domain bought elsewhere is changed where it was bought.')
}

export const pathOf = ({ id }: OwnedDomain): string => at`/api/domains/my/${id}`

/** 2027-12-30, the day a registry means. */
export const day = (date: string | null | undefined): string | null => (date ? new Date(date).toISOString().slice(0, 10) : null)
