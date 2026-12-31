import { z } from 'zod'
import { appRequest, resolveDataSpaceId } from '../lib/api.js'
import { confirmed, confirmInput } from '../lib/confirm.js'
import { at } from '../shared/api-path.js'

interface Account { account_id: string; account_label: string }
interface State { name: string; enabled: boolean; accounts: Account[] }

const projectId = z.string().describe('Project ID')
const service = z.string().describe('The service, by its name: gmail, google-calendar, slack, stripe, github, linear')

/** An app that shares a data space is let in by the switches of the app that made it: its code carries that ID. As in the console. */
const pathOf = async (id: string) => at`/api/projects/${await resolveDataSpaceId(id)}/integrations`

/** On means that the project's code acts as somebody. The agent passes on who that is instead of guessing. */
function withWhose<T extends State>(state: T) {
  if (!state.enabled) return state
  const names = state.accounts.map((one) => one.account_label)
  if (!names.length) return { ...state, next: `No ${state.name} account is connected yet. Call blink_connector_connect.` }
  return { ...state, tell_the_user: `This project's code now acts as ${names.length === 1 ? names[0] : `any of ${names.join(', ')}`} at ${state.name}, with everything they allowed at sign-in. People who use the app see what the backend returns, so every route has to check who is asking.` }
}

export const connectorAccountTools = {
  blink_connector_accounts: {
    description: 'Every connected account of the workspace with its ID, on or off for this project, and the default account. blink_connector_linked shows only what is on.',
    inputSchema: z.strictObject({ projectId, service: service.optional() }),
    execute: async ({ projectId: id, service: name }: { projectId: string; service?: string }) => {
      const { providers } = await appRequest(await pathOf(id) + (name ? at`?provider=${name}` : '')) as { providers: Record<string, State> }
      return { connectors: Object.fromEntries(Object.entries(providers).filter(([, state]) => name || state.accounts.length || state.enabled)) }
    },
  },
  blink_connector_connect: {
    description: 'Connect an account at a service, or say which one is connected. Only a person can sign in there: you get one link that opens exactly that sign-in. Works for every service, GitHub, Linear and Jira too. Afterwards the connector is on for the project, unless somebody had switched it off.',
    inputSchema: z.strictObject({
      projectId, service,
      besides: z.array(z.string()).optional().describe('IDs of accounts that are connected already, to connect one more'),
    }),
    execute: async ({ projectId: id, service: name, besides }: { projectId: string; service: string; besides?: string[] }) =>
      withWhose(await appRequest(`${await pathOf(id)}/connect`, { body: { provider: name, ...(besides && { besides }) } }) as State),
  },
  blink_connector_switch: {
    description: "Let this project's code use a service, or refuse its calls, or choose the account a call gets that names none. On opens every account of that service in the workspace, for everybody who uses the app: tell the user whose account it is before you switch it on.",
    inputSchema: z.strictObject({
      projectId, service,
      on: z.boolean().optional(),
      defaultAccountId: z.string().optional().describe('An account_id from blink_connector_accounts'),
    }),
    execute: async ({ projectId: id, service: name, on, defaultAccountId }: { projectId: string; service: string; on?: boolean; defaultAccountId?: string }) => {
      if (on === undefined && !defaultAccountId) throw new Error('Name on, defaultAccountId or both. Nothing was changed.')
      const body = { provider: name, ...(on !== undefined && { enabled: on }), ...(defaultAccountId && { default_account_id: defaultAccountId }) }
      const { provider, connector } = await appRequest(await pathOf(id), { method: 'PATCH', body }) as { provider: string; connector: State }
      return { provider, ...(on ? withWhose(connector) : connector) }
    },
  },
  blink_connector_disconnect: {
    description: 'End a connected account for every project and AI agent of the workspace. A project that is linked with a GitHub repository stays linked. To close it for this project only, use blink_connector_switch. Needs confirm.',
    inputSchema: z.strictObject({ projectId, service, accountId: z.string().describe('An account_id from blink_connector_accounts'), ...confirmInput }),
    execute: async ({ projectId: id, service: name, accountId, confirm }: { projectId: string; service: string; accountId: string; confirm?: boolean }) => {
      confirmed(`This disconnects ${accountId} from ${name} in the whole workspace: every project that uses it and every AI agent lose it.`, { confirm })
      return appRequest(await pathOf(id), { method: 'DELETE', body: { provider: name, account_id: accountId } })
    },
  },
}
