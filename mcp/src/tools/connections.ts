import { createHash } from 'node:crypto'
import { z } from 'zod'
import { ApiError, appRequest, ToolRefusal } from '../lib/api.js'
import { confirmed, confirmInput } from '../lib/confirm.js'
import { connectorAccountTools } from './connector-accounts.js'
import { githubLinkTools } from './github-link.js'
import { secretOf } from '../lib/local-file.js'
import { at } from '../shared/api-path.js'

const projectId = z.string().describe('Project ID')
const authPath = (id: string) => at`/api/projects/${id}/auth`
const securityPath = (id: string) => at`/api/project/${id}/security`

/** Only the fields somebody named: what is left out stays as it is. */
const named = <T extends Record<string, unknown>>(fields: T) => Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined))

const BRAND = {
  name: 'brandName', fromName: 'fromName', logoUrl: 'logoUrl', color: 'accentColor', replyTo: 'replyTo', backTo: 'verifyRedirectUrl', hideBlink: 'hideBlinkBranding',
} as const
type BrandInput = { [K in keyof typeof BRAND]?: string | boolean }

/** The brand is saved whole, so the parts nobody named are sent back as they are. An empty text takes a part away. */
async function saveBrand(id: string, input: BrandInput) {
  const { auth } = await appRequest(authPath(id)) as { auth: { branding?: Record<string, unknown> } }
  const changes = Object.fromEntries((Object.keys(BRAND) as Array<keyof typeof BRAND>).map((key) => [BRAND[key], input[key]]))
  const brand = Object.entries({ ...auth.branding, ...named(changes) }).filter(([, value]) => value !== '' && value !== false)
  return putBrand(id, brand.length ? Object.fromEntries(brand) : null)
}

async function putBrand(id: string, branding: Record<string, unknown> | null) {
  const { auth } = await appRequest(authPath(id), { method: 'PUT', body: { branding } }) as { auth: { branding?: unknown } }
  return { success: true, brand: auth.branding ?? null }
}

const provider = z.enum(['google', 'github', 'microsoft', 'apple'])
const byocInput = z.strictObject({
  projectId,
  provider,
  clientId: z.string().optional().describe('Google, GitHub, Microsoft: OAuth client ID'),
  tenantId: z.string().optional().describe("Microsoft: the Directory (tenant) ID from the app's Overview page in Azure. Needed only when the app signs in people of one organization. An empty text takes a saved one away"),
  serviceId: z.string().optional().describe('Apple: Services ID'),
  teamId: z.string().optional().describe('Apple: Team ID'),
  keyId: z.string().optional().describe('Apple: Key ID'),
  secretFile: z.string().optional().describe('Path of a file in the project with the client secret, or with the .p8 private key for Apple. Better than secret: it stays out of the conversation. Have the user keep it out of git and delete it afterwards'),
  secret: z.string().optional().describe('The client secret or .p8 private key itself. Leave both out to keep the saved one'),
})

/** Credentials saved for a provider that is off leave it off. They are saved by now, so settings that can't be read are no failure. */
async function isSwitchedOff(id: string, name: string): Promise<boolean> {
  const { auth } = await appRequest(authPath(id)).catch(() => ({})) as { auth?: { providers?: Record<string, boolean | { disabled?: boolean }> } }
  const setting = auth?.providers?.[name]
  return typeof setting === 'object' ? !!setting.disabled : setting === false
}

async function saveCredentials({ projectId: id, provider: name, ...input }: z.infer<typeof byocInput>) {
  const secret = await secretOf(input.secret, input.secretFile)
  const body = name === 'apple'
    ? { service_id: input.serviceId, team_id: input.teamId, key_id: input.keyId, private_key: secret }
    : { client_id: input.clientId, client_secret: secret }
  await appRequest(`${authPath(id)}/byoc`, { body: { provider: name, ...named({ ...body, tenant_id: input.tenantId }) } })
  const next = 'redirect_url has to be the redirect or return URL in the user\'s own app at the provider.'
  const saved = { success: true, provider: name, redirect_url: `https://blink.new/api/auth/${name}/callback`, next }
  if (!await isSwitchedOff(id, name)) return saved
  return { ...saved, enabled: false, next: `${next} Sign-in with ${name} is off. Turn it on: blink_auth_set_config with ${JSON.stringify({ projectId: id, provider: name, enabled: true })}.` }
}

type Side = 'read' | 'write'
type TableRule = { read?: string; write?: string; membership?: Record<string, unknown> }
interface Policy { modules?: { db?: { tables?: Record<string, TableRule> } } }

/** A side with "default" loses its own rule. PATCH can't take one away, so the policy is saved whole, over the version it was read from. */
async function withoutSides(id: string, table: string, rule: TableRule, tries = 3): Promise<unknown> {
  const { policy, version, data_space_id: space } = await appRequest(securityPath(id)) as { policy: Policy; version: string; data_space_id?: string }
  const tables = { ...policy.modules?.db?.tables }
  const spellings = Object.keys(tables).filter((name) => name.toLowerCase() === table.toLowerCase())
  for (const name of spellings.length ? spellings : [table]) {
    const next: TableRule = { ...tables[name], ...rule }
    for (const side of ['read', 'write'] as Side[]) if (next[side] === 'default') delete next[side]
    if (next.read || next.write || next.membership) tables[name] = next
    else delete tables[name]
  }
  const body = { policy: { ...policy, modules: { ...policy.modules, db: { ...policy.modules?.db, tables } } }, version }
  try {
    return await appRequest(securityPath(id) + (space ? at`?data_space=${space}` : ''), { method: 'PUT', body })
  } catch (error) {
    if (tries > 1 && error instanceof ApiError && error.code === 'POLICY_STALE') return withoutSides(id, table, rule, tries - 1)
    throw error
  }
}

const tableInput = z.strictObject({
  projectId,
  table: z.string(),
  read: z.enum(['default', 'owner', 'signed_in', 'public', 'membership', 'deny']).optional()
    .describe('owner: each person reads only their own rows. signed_in: signed-in people read every row. public: anyone, without signing in. membership: rows of their own group. deny: nobody. default: the rule for tables without one'),
  write: z.enum(['default', 'owner', 'signed_in', 'public_insert', 'membership', 'deny']).optional()
    .describe('owner: people add rows and change only their own. signed_in: they change and delete every row. public_insert: anyone adds a row without signing in, nobody changes one. membership: rows of their own group. deny: only the backend'),
  membership: z.strictObject({
    table: z.string().describe('The table that lists who belongs to which group'),
    user_field: z.string().default('user_id').describe('Its column with the person'),
    resource_field: z.string().describe('Its column with the group'),
    row_field: z.string().describe('The column with the group in the protected table'),
    role_field: z.string().optional(),
    write_roles: z.array(z.string()).optional().describe('Roles that may write; needs role_field'),
  }).optional().describe('Needed for the mode membership, unless the table had it before'),
})

/** A rule the server refused is no success, and the reason names the table. */
function sayRefused(result: unknown): unknown {
  const { rejected } = result as { rejected?: { table: string; error: string }[] }
  if (rejected?.length) throw new Error(rejected.map(({ table, error }) => `${table}: ${error}`).join('\n'))
  return result
}

/** How the table's groups worked before, so that naming the mode is enough to use them again. */
async function storedMembership(id: string, table: string) {
  const { policy } = await appRequest(securityPath(id)) as { policy: Policy }
  const [, rule] = Object.entries(policy.modules?.db?.tables ?? {}).find(([name]) => name.toLowerCase() === table.toLowerCase()) ?? []
  if (!rule?.membership) throw new Error(`${table} has no groups yet, so the mode membership needs the input membership. Nothing was changed.`)
  return rule.membership
}

async function saveTableRule({ projectId: id, table, ...rule }: z.infer<typeof tableInput>) {
  if (!rule.read && !rule.write) throw new Error('Name read, write or both. Nothing was changed.')
  const edit = named(rule) as TableRule
  if (!edit.membership && [edit.read, edit.write].includes('membership')) edit.membership = await storedMembership(id, table)
  if (edit.read === 'default' || edit.write === 'default') return withoutSides(id, table, edit)
  return sayRefused(await appRequest(securityPath(id), { method: 'PATCH', body: { tables: { [table]: edit } } }))
}

interface PolicyPlan { changes: Array<{ path: string; from: unknown; to: unknown; means?: string }>; opens: string | null; version: string; data_space_id: string }

/** The name of what was shown: every change, what opens, and the rules it looked at. A second call saves that or nothing. */
function nameOf({ changes, opens, version, data_space_id }: PolicyPlan): string {
  // The server may name the same changes in another order the next time.
  const all = changes.map(({ path, from, to }) => JSON.stringify([path, from, to])).sort()
  return createHash('sha256').update(JSON.stringify([all, opens, version, data_space_id])).digest('hex').slice(0, 16)
}

/** Looks first, always: the save is only for a plan that came from here and still holds. */
async function applyPolicy({ projectId: id, policy, plan: agreed }: { projectId: string; policy: Record<string, unknown>; plan?: string }) {
  const plan = await appRequest(`${securityPath(id)}/plan`, { body: { policy } }) as PolicyPlan
  const { changes, opens, version, data_space_id: space } = plan
  if (!changes.length) return { saved: false, changes, next: 'The project has these rules already. Nothing was changed.' }
  if (agreed === undefined) {
    return { saved: false, changes, people_without_an_account_then_reach: opens, plan: nameOf(plan), next: 'Nothing was changed yet. Show the user the changes and what opens. If they agree, call this tool again with the same policy and this plan.' }
  }
  if (agreed !== nameOf(plan)) throw new ToolRefusal('POLICY_STALE', 'This plan is not what the policy would change now. Nothing was changed.', 'Call the tool again without plan, and show the user the changes it names.')
  const saved = await appRequest(`${securityPath(id)}?${new URLSearchParams({ data_space: space })}`, { method: 'PUT', body: { policy, version } }) as { version: string }
  return { saved: true, changes, people_without_an_account_then_reach: opens, version: saved.version }
}

/** Sign-in, who may read and write what, connected accounts, GitHub. */
export const connectionTools = {
  ...connectorAccountTools,
  ...githubLinkTools,
  blink_auth_brand: {
    description: "Change the brand on Blink's sign-in page and in its emails (verify your email, new password, sign-in link). What you leave out stays; an empty text takes that part away. blink_auth_get_config shows it. Needs the Business plan or higher.",
    inputSchema: z.strictObject({
      projectId,
      name: z.string().optional().describe('Name of the app'),
      fromName: z.string().optional().describe('Name the emails come from'),
      logoUrl: z.string().optional().describe('https address of the logo'),
      color: z.string().optional().describe('Color of the buttons, #RRGGBB'),
      replyTo: z.string().optional().describe("The owner's verified address, or one on a domain of the project"),
      backTo: z.string().optional().describe("Page of the app where people go after verifying their email or a new password"),
      hideBlink: z.boolean().optional().describe("Leave Blink's name out"),
      clear: z.boolean().optional().describe('Take the whole brand away'),
    }),
    execute: async ({ projectId: id, clear, ...input }: { projectId: string; clear?: boolean } & BrandInput) => {
      const changes = Object.keys(named(input)).length
      if (clear && changes) throw new Error('clear takes the whole brand away, so it goes alone. Nothing was changed.')
      if (!clear && !changes) throw new Error('Name what to change, or clear. Nothing was changed.')
      return clear ? putBrand(id, null) : saveBrand(id, input)
    },
  },
  blink_auth_credentials_set: {
    description: "Sign people in with the user's own Google, GitHub, Microsoft or Apple app instead of Blink's. Blink tries the credentials with the provider before it saves them.",
    inputSchema: byocInput,
    execute: saveCredentials,
  },
  blink_auth_credentials_remove: {
    description: "Delete the project's own credentials for a provider and go back to Blink's app. The provider stays on or off, as it was. Needs confirm.",
    inputSchema: z.strictObject({ projectId, provider, ...confirmInput }),
    execute: async ({ projectId: id, provider: name, confirm }: { projectId: string; provider: string; confirm?: boolean }) => {
      confirmed(`This deletes the saved ${name} credentials of ${id}.`, { confirm })
      return appRequest(`${authPath(id)}/byoc`, { method: 'DELETE', body: { provider: name } })
    },
  },
  blink_security_check: {
    description: 'Find what others can read and write in the live app: open tables and views, open features, what one person may spend on AI. Each finding says who gets in and how to close it. Changes nothing. Call it before a launch and after changing tables or rules, and ask the user about the findings that may be meant, such as a public blog.',
    inputSchema: z.strictObject({ projectId }),
    execute: async ({ projectId: id }: { projectId: string }) => appRequest(`${securityPath(id)}/check`),
  },
  blink_security_table: {
    description: 'Set who can read and write one database table from the app. A side you leave out keeps its rule. The backend always reads and writes everything. A new table without a rule follows the rule for all others (blink_security_get). read public and write public_insert open it to people without an account, so ask the user first.',
    inputSchema: tableInput,
    execute: saveTableRule,
  },
  blink_security_apply: {
    description: "Save a project's whole security policy at once. Take `policy` from blink_security_get, change it and send all of it: a table's rule that is not in it is taken away, and an unknown field is refused by its name. The first call changes nothing: it shows every change, what people without an account could then reach, and a `plan`. Ask the user, then call it again with the same policy and that plan. For one table or one module use blink_security_table or blink_security_set.",
    inputSchema: z.strictObject({
      projectId,
      policy: z.record(z.string(), z.unknown()).describe('The whole policy: version, defaults and modules'),
      plan: z.string().optional().describe('From the first answer, once the user agreed. Saves exactly what it showed, or nothing'),
    }),
    execute: applyPolicy,
  },
  blink_security_rls: {
    description: "Set the rule for tables without one of their own. owner: each person reads and writes only their own rows. none: signed-in people read and write every row.",
    inputSchema: z.strictObject({
      projectId,
      mode: z.enum(['owner', 'none']),
      ownerField: z.string().optional().describe('Column with the ID of the person a row belongs to. Default: the one that is set, else user_id'),
    }),
    execute: async ({ projectId: id, mode, ownerField }: { projectId: string; mode: string; ownerField?: string }) =>
      sayRefused(await appRequest(securityPath(id), { method: 'PATCH', body: { rls_mode: mode, ...named({ owner_field: ownerField }) } })),
  },
}
