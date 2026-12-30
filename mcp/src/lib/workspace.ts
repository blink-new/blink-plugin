import { appRequest } from './api.js'
import { at } from '../shared/api-path.js'

export interface Workspace { id: string; name: string }

/** The workspace named, else the one the key belongs to: a workspace key lists no other. */
export async function workspaceIdFor(named?: string): Promise<string> {
  if (named) return named
  const mine = await appRequest('/api/workspaces') as Workspace[]
  if (mine.length === 1) return mine[0].id
  throw new Error(`Say which workspace with workspaceId. Yours: ${mine.map((one) => `${one.name} (${one.id})`).join(', ') || 'none'}.`)
}

export const workspacePath = (id: string, rest = '') => at`/api/workspaces/${id}` + rest
