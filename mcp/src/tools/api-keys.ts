import { z } from 'zod'
import { ApiError, appRequest, ToolRefusal } from '../lib/api.js'
import { confirmed, confirmInput } from '../lib/confirm.js'
import { blinkFile, savePrivate } from '../lib/private-file.js'
import { at } from '../shared/api-path.js'

/** Blink keeps limits in a credit's worth, a quarter dollar. People say dollars. */
const CREDIT_USD = 0.25
const usdOf = (worth: unknown) => (typeof worth === 'number' ? Math.round(worth * CREDIT_USD * 1e6) / 1e6 : null)
const PERIODS = { day: 'daily', week: 'weekly', month: 'monthly', total: null } as const
type Period = keyof typeof PERIODS

interface Row {
  id: string; name: string; key_prefix: string; created_at: string; last_used_at: string | null; expires_at: string | null; paused_at: string | null; permissions?: string[]; from_before?: boolean
  credit_limit?: number | null; limit_reset?: string | null; spent?: number | null; allowed_models?: string[]; allowed_ips?: string[]
  in_use?: boolean; keys_made?: number; pending_networks?: { asn: number; asn_org: string | null }[]
}

function stateOf(row: Row): string {
  if (row.expires_at && Date.parse(row.expires_at) <= Date.now()) return 'expired'
  if (row.paused_at) return 'paused'
  if (row.credit_limit != null && (row.spent ?? 0) >= row.credit_limit) return 'limit_reached'
  return row.pending_networks?.length ? 'waits_for_network' : 'on'
}

const shown = (kind: 'workspace' | 'management') => (row: Row) => ({
  id: row.id, name: row.name, kind, state: stateOf(row), key_prefix: row.key_prefix, permissions: row.permissions ?? [], from_before: row.from_before ?? false,
  limit_usd: usdOf(row.credit_limit), limit_per: row.credit_limit == null ? null : (Object.keys(PERIODS) as Period[]).find((one) => PERIODS[one] === (row.limit_reset ?? null)) ?? null,
  spent_usd: usdOf(row.spent), expires_at: row.expires_at, models: row.allowed_models ?? [], networks: row.allowed_ips ?? [],
  created_at: row.created_at, last_used_at: row.last_used_at, in_use: row.in_use ?? false, keys_made: row.keys_made ?? 0, waits_for_networks: row.pending_networks ?? [],
})
type Key = ReturnType<ReturnType<typeof shown>>

/** Management keys are the owner's: for anybody else there are none to show. */
async function managementKeys(): Promise<Key[]> {
  try {
    return (await appRequest('/api/ai-gateway/management-keys') as { data: Row[] }).data.map(shown('management'))
  } catch (error) {
    if (error instanceof ApiError && error.status === 403 && !error.body?.needs_person) return []
    throw error
  }
}

async function listKeys(): Promise<Key[]> {
  const [keys, management] = await Promise.all([appRequest('/api/workspace/api-keys') as Promise<Row[]>, managementKeys()])
  return [...keys.map(shown('workspace')), ...management]
}

/** By its id, or by a name that only one key has. */
async function findKey(wanted: string): Promise<Key> {
  const keys = await listKeys()
  const hits = keys.filter((key) => key.id === wanted)
  const named = hits.length ? hits : keys.filter((key) => key.name.toLowerCase() === wanted.toLowerCase())
  if (named.length === 1) return named[0]
  if (named.length) throw new ToolRefusal('KEY_NAME_NOT_UNIQUE', `${named.length} keys are called "${wanted}".`, `Name one by its id: ${named.map((key) => key.id).join(', ')}`)
  throw new ToolRefusal('KEY_NOT_FOUND', `There is no API key "${wanted}" that you can see in this workspace.`, 'blink_api_key_list has them all.')
}

const pathOf = ({ kind, id }: Key) => (kind === 'management' ? at`/api/ai-gateway/management-keys/${id}` : at`/api/workspace/api-keys/${id}`)

const limits = {
  limitUsd: z.number().min(0.01).nullable().optional().describe('The most this one key may spend on AI, in dollars. null: no limit. All keys together have the budget of blink_ai_rules_set'),
  limitPer: z.enum(['day', 'week', 'month', 'total']).optional().describe('When the limit starts again; total never does. Default: month'),
  expiresAt: z.string().nullable().optional().describe('When it ends, such as 2027-06-30T00:00:00Z. null: never'),
  models: z.array(z.string()).optional().describe('AI models it may call: an id, "anthropic/*" or "type:image". Empty: all'),
  networks: z.array(z.string()).optional().describe('IP addresses or ranges it works from. Empty: all'),
}
interface Limits { limitUsd?: number | null; limitPer?: Period; expiresAt?: string | null; models?: string[]; networks?: string[] }

/** `now`: the key as it is, so a first limit counts by the month and a limit that is there keeps its period. */
function limitBody({ limitUsd, limitPer, expiresAt, models, networks }: Limits, now?: Key) {
  if (limitPer && (limitUsd === undefined ? now?.limit_usd == null : limitUsd === null)) throw new ToolRefusal('LIMIT_NEEDED', 'limitPer says how often a limit starts again, and there is no limit.', 'Send limitUsd too.')
  const reset = limitPer ? PERIODS[limitPer] : limitUsd === null ? null : limitUsd !== undefined && now?.limit_usd == null ? PERIODS.month : undefined
  return {
    ...(limitUsd !== undefined && { credit_limit: limitUsd === null ? null : Math.round((limitUsd / CREDIT_USD) * 1000) / 1000 }),
    ...(reset !== undefined && { limit_reset: reset }), ...(expiresAt !== undefined && { expires_at: expiresAt }),
    ...(models && { allowed_models: models }), ...(networks && { allowed_ips: networks }),
  }
}

function onlyNameAndEnd({ limitUsd, limitPer, models, networks }: Limits) {
  if (limitUsd === undefined && !limitPer && !models && !networks) return
  throw new ToolRefusal('MANAGEMENT_KEY_HAS_NO_LIMITS', 'A management key has a name and an end, nothing else: it calls no model and spends nothing.', 'Limit the keys it makes instead, or make a workspace key.')
}

/** Blink shows a key once. What a tool answers stays in the conversation, so the key goes into a file only this user can read. */
function keepKey(id: string, key: string) {
  const file = blinkFile('new-keys', `${id}.key`)
  savePrivate(file, key)
  return {
    key_file: file,
    next: `The key is in that file and nowhere else. Put it where it belongs without printing it, such as: gh secret set BLINK_API_KEY < ${file}. Then delete the file.`,
  }
}

interface CreateInput extends Limits { name: string; permissions?: string[]; management?: boolean }

async function createKey({ name, permissions = [], management, ...rest }: CreateInput) {
  if (management) onlyNameAndEnd(rest)
  if (management && permissions.length) throw new ToolRefusal('MANAGEMENT_KEY_HAS_NO_PERMISSIONS', 'A management key only makes and limits keys that call AI models.', 'Leave out permissions, or leave out management.')
  const made = management
    ? await appRequest('/api/ai-gateway/management-keys', { body: { name, ...limitBody(rest) } }) as { id: string; key: string }
    : await appRequest('/api/workspace/api-keys', { body: { name, permissions, ...limitBody(rest) } }) as { id: string; key_value: string; expires_at: string | null }
  const key = 'key' in made ? made.key : made.key_value
  return { id: made.id, name, kind: management ? 'management' : 'workspace', permissions, expires_at: 'expires_at' in made ? made.expires_at : rest.expiresAt ?? null, ...keepKey(made.id, key) }
}

function whatIsLost(key: Key, withMade?: boolean): string {
  const made = !key.keys_made ? '' : withMade ? ` So do the ${key.keys_made} it made.` : ` The ${key.keys_made} it made will go on working; withMade: true ends them too.`
  return `The key "${key.name}" (${key.id}) stops working at once and for good.${key.in_use ? ' It is the one these tools are using now.' : ''}${made}`
}

interface LogPage { name: string; key_prefix: string; entries: object[]; next: string | null }

/** An id goes to Blink as it is: a key that has ended is in no list, and still has its log. */
async function readLog({ key, limit, cursor }: { key: string; limit: number; cursor?: string }) {
  const id = /^wak_\w+$/.test(key) ? key : (await findKey(key)).id
  const query = new URLSearchParams({ limit: String(limit), ...(cursor && { after: cursor }) })
  const { name, key_prefix, entries, next } = await appRequest(at`/api/workspace/api-keys/${id}/log?${query}`) as LogPage
  return { id, name, key_prefix, entries, next_cursor: next }
}

const PERMISSIONS = ['buy', 'admin', 'accounts'] as const
const which = z.string().describe('Its id, or its name when only one key has it')

export const apiKeyTools = {
  blink_api_key_list: {
    description: "The workspace's API keys: what each may do, its limits, what it spent, and what stops it. from_before: made without permissions, so it can also invite people, open files and data to visitors and read a project's permanent key; blink_api_key_permission ends that. Never the key itself.",
    inputSchema: z.strictObject({}),
    execute: async () => ({ keys: await listKeys() }),
  },
  blink_api_key_log: {
    description: 'What a key did with its permissions, and what it was refused, newest first: money, access and connected accounts. Everyday work is not listed. It goes on after the key has ended; then give its id.',
    inputSchema: z.strictObject({ key: which, limit: z.number().int().min(1).max(100).default(20), cursor: z.string().optional().describe('next_cursor of the page before') }),
    execute: readLog,
  },
  blink_api_key_create: {
    description: 'Make an API key for CI, a server or another agent: one for each. The key is saved in a private file on this computer and not shown. It does everyday work; it may buy, manage access or use the connected accounts only if the user wants that and the key in use may do it too.',
    inputSchema: z.strictObject({
      name: z.string(),
      permissions: z.array(z.enum(PERMISSIONS)).optional().describe('buy: spend new money. admin: manage keys, people and access. accounts: use the connected Gmail, Slack, GitHub and other accounts'),
      management: z.boolean().optional().describe('true: a management key, which only makes and limits keys for the AI gateway'),
      ...limits,
    }),
    execute: createKey,
  },
  blink_api_key_update: {
    description: 'Rename a key, change its limit, end, models or networks, pause it (paused: true) or let it work again (paused: false). What you leave out stays.',
    inputSchema: z.strictObject({ key: which, name: z.string().optional(), paused: z.boolean().optional(), ...limits }),
    execute: async ({ key: wanted, name, paused, ...rest }: Limits & { key: string; name?: string; paused?: boolean }) => {
      const key = await findKey(wanted)
      if (key.kind === 'management') onlyNameAndEnd(rest)
      await appRequest(pathOf(key), { method: 'PATCH', body: { ...(name !== undefined && { name }), ...(paused !== undefined && { paused }), ...limitBody(rest, key) } })
      return findKey(key.id)
    },
  },
  blink_api_key_delete: {
    description: 'End a key for good. If somebody else has the key, use withMade: true, which also ends every key they made with it.',
    inputSchema: z.strictObject({ key: which, withMade: z.boolean().optional().describe('Also end every key that was made with it'), ...confirmInput }),
    execute: async ({ key: wanted, withMade, confirm }: { key: string; withMade?: boolean; confirm?: boolean }) => {
      const key = await findKey(wanted)
      confirmed(whatIsLost(key, withMade), { confirm })
      const query = !withMade ? '' : key.kind === 'management' ? '?keys=delete' : '?with_made=true'
      const { ended } = await appRequest(`${pathOf(key)}${query}`, { method: 'DELETE' }) as { ended?: number }
      return { deleted: true, id: key.id, ...(ended !== undefined && { keys_ended: ended }) }
    },
  },
  blink_api_key_permission: {
    description: 'Let a key buy, manage access or use the connected accounts, or take that away. No key can give it, so allow: true returns a link for the person the key belongs to. from_before with allow: false: from now on the key may do only what its permissions say.',
    inputSchema: z.strictObject({ key: which, permission: z.enum([...PERMISSIONS, 'from_before']), allow: z.boolean() }),
    execute: async ({ key: wanted, permission, allow }: { key: string; permission: string; allow: boolean }) => {
      const key = await findKey(wanted)
      if (key.kind === 'management') throw new ToolRefusal('MANAGEMENT_KEY_HAS_NO_PERMISSIONS', 'A management key can only make and limit AI keys.', 'Make a workspace key instead: blink_api_key_create.')
      if (allow && permission === 'from_before') throw new ToolRefusal('FROM_BEFORE_CANT_BE_GIVEN', 'What a key made without permissions could do can only be taken away.', 'Give it admin instead: permission "admin", allow true.')
      const body = allow ? { allow: permission } : permission === 'from_before' ? { from_before: false } : { permissions: key.permissions.filter((one) => one !== permission) }
      return { id: key.id, ...await appRequest(`${pathOf(key)}/permissions`, { body }) as { permissions: string[]; from_before?: boolean } }
    },
  },
  blink_api_key_allow_network: {
    description: 'Let a key work on a new network it is paused on (waits_for_networks in the list). No key can allow it, so this returns a link for the workspace owner.',
    inputSchema: z.strictObject({ key: which, asn: z.number().int().positive().describe('The number of the network') }),
    execute: async ({ key: wanted, asn }: { key: string; asn: number }) => {
      const key = await findKey(wanted)
      await appRequest(at`/api/workspace/api-keys/${key.id}/networks`, { body: { asn, action: 'approve' } })
      return { id: key.id, network: asn, allowed: true }
    },
  },
}
