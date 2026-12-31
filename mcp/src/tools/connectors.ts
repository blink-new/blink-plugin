import { z } from 'zod'
import { resolveDataSpaceId, resourcesRequest } from '../lib/api.js'
import { transformConnectorResponse } from '../lib/connector-transform.js'
import { at } from '../shared/api-path.js'

const CONNECT = 'None? blink_connector_connect gives the user one link that connects an account, and blink_connector_switch turns the connector on.'

/** An app that shares a data space goes by the switches of that data space, as its own code does. Core does not look that up. */
const spaceOf = resolveDataSpaceId

export const connectorTools = {
  blink_connector_exec: {
    description: 'Execute an API call on a connected OAuth provider (e.g. Google, Notion, Slack, GitHub, Stripe, Jira). Responses are optimized for agent consumption: Gmail bodies decoded to text; GitHub file contents decoded from base64; binary attachments stripped to metadata. The key needs the permission accounts: without it nothing happens and you get a link for the user.',
    inputSchema: z.strictObject({
      projectId: z.string().describe('Project ID (needed for workspace context)'),
      provider: z.string().describe('Provider name (e.g. notion, slack, github, google_sheets, stripe)'),
      endpoint: z.string().describe('Path in the service\'s own API (e.g. /chat.postMessage for Slack, /search for Notion)'),
      httpMethod: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']).optional().default('GET'),
      params: z.record(z.string(), z.unknown()).optional().describe('Request body or query params (JSON)'),
      accountId: z.string().optional().describe('The account to use when several are connected. blink_connector_linked lists the IDs'),
    }),
    execute: async (input: { projectId: string; provider: string; endpoint: string; httpMethod?: string; params?: Record<string, unknown>; accountId?: string }) => {
      const body: Record<string, unknown> = { method: input.endpoint, http_method: input.httpMethod ?? 'GET', project_id: await spaceOf(input.projectId) }
      if (input.params) body.params = input.params
      if (input.accountId) body.account_id = input.accountId
      const response = await resourcesRequest(at`/v1/connectors/${input.provider}/execute`, { body })
      return transformConnectorResponse(input.provider, input.endpoint, response)
    },
  },
  blink_connector_linked: {
    description: 'List the connected accounts that are on for a project, with their IDs. One is missing? blink_connector_accounts also shows those that are off.',
    inputSchema: z.strictObject({ projectId: z.string() }),
    execute: async ({ projectId }: { projectId: string }) =>
      resourcesRequest(at`/v1/connectors/linked?project_id=${await spaceOf(projectId)}`),
  },
  blink_connector_status: {
    description: `Check whether an account of one provider is connected and on for the project. ${CONNECT}`,
    inputSchema: z.strictObject({ projectId: z.string(), provider: z.string().describe('Provider name') }),
    execute: async (input: { projectId: string; provider: string }) =>
      resourcesRequest(at`/v1/connectors/${input.provider}/status?project_id=${await spaceOf(input.projectId)}`),
  },
}
