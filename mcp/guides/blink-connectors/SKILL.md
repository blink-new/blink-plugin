---
name: blink-connectors
description: OAuth connector system for 38+ third-party services. Execute API calls to Google, Notion, Slack, Discord, GitHub, Stripe, Jira, HubSpot, Salesforce, LinkedIn, and more.
metadata:
  short: "Slack, Google, Notion, Stripe and other services"
  commands: "connector linkedin twitter"
---

## Getting Started

```bash
# List available providers
blink connector providers

# Check connection status
blink connector status slack

# Execute an API call
blink connector exec slack /conversations.list GET
```

## MCP Tools

| Tool | Description |
|------|-------------|
| `blink_connector_exec` | Execute API call through a connected provider |
| `blink_connector_linked` | List all OAuth providers currently connected for a project |
| `blink_connector_status` | Check connection status for a specific provider |

## Connect an account

```bash
blink connector connect gmail            # One link that opens exactly this sign-in
blink connector accounts                 # Every account with its ID, and what is on for this project
blink connector on gmail                 # Let this project's code use it
blink connector off gmail                # Refuse its calls again; the account stays connected
blink connector default gmail ada@acme.com   # The account a call gets that names none
blink connector disconnect gmail ada@acme.com --yes   # Ends it for every project and AI agent of the workspace
```

`connect` works for every service, also for GitHub, Linear and Jira. **Only a person can sign in at the service.** As an agent you get exit code 9 and the link in `error.needs_person.url`: show the whole link to the user, and run the same command again when they say it is done. The link opens a page of Blink that names the service, the project and the key that asked; its button goes on to the service. It then says which account came. `--besides ada@acme.com` asks for one more account.

**Tell the user whose account it is before you switch one on.** On means that the project's code acts as that person, with everything they allowed, for everybody who uses the app. So check who is asking in every route that calls a connector. Switching, connecting and disconnecting take the permission `admin` of an API key; without it you get a link that asks for it.

**Calling a service takes the permission `accounts` of an API key.** Without it a call answers `KEY_PERMISSION_NEEDED` and does nothing: show the user `needs_person.url`, and add `--wait` to go on by itself once they allowed it. Listing what is connected needs nothing.

## SDK Usage

Server code only (Blink Backend or your own server) with the project secret key. Browser and mobile calls are refused with 403 `CONNECTOR_SERVER_KEY_REQUIRED`, because every call acts as the project owner's connected account. The frontend calls your backend route, which checks the app user and then calls the connector.

```typescript
const blink = createClient({ projectId: env.BLINK_PROJECT_ID, secretKey: env.BLINK_SECRET_KEY })

// Check status
const status = await blink.connectors.status('slack')

// GET request
const channels = await blink.connectors.execute('slack', {
  method: '/conversations',
  http_method: 'GET',
  params: { types: 'public_channel,private_channel' }
})

// POST request
await blink.connectors.execute('slack', {
  method: '/chat/postMessage',
  http_method: 'POST',
  params: { channel: 'C1234', text: 'Hello from Blink!' }
})
```

## Several accounts of one service

A workspace can connect two Gmails or two Slack workspaces. Name the account, or Blink picks one:

```typescript
const sent = await blink.connectors.execute('slack', {
  method: '/chat/postMessage',
  http_method: 'POST',
  params: { account_id: 'T0123ABCD', channel: 'C1234', text: 'Hello from Blink!' }
})
sent.account_id // the account that answered (SDK 3.0.9 and 2.12.13 on; not part of its JSON)
```

- **SDK: put `account_id` inside `params`.** Every version sends it from there, on reads and writes. Beside `params` works from `@blinkdotnew/sdk` 3.0.9 and 2.12.13 on; an older one drops it and ANOTHER account answers.
- **CLI:** `--account <id>`. **MCP:** `accountId`. **HTTP (`/v1/connectors/<provider>/execute`):** `account_id` at the top level of the body, not inside `params`.
- An account that isn't connected fails. Blink never uses another one instead.
- With two or more connected, always name one before a write, or a message can leave from the wrong account.
- The IDs: `blink connector accounts`, MCP's `blink_connector_linked`, or the project's Connectors page, `https://cloud.blink.new/project/<project id>/connectors`.

## Available Providers

**The CLI, MCP and HTTP take the service's own API path. `blink.connectors` in a backend has paths of its own for some services.** A path of the wrong kind gets a 404 or an "unknown method".

| Provider | In a backend: name and paths | CLI, MCP and HTTP: name and paths |
|----------|-----|-----------------|
| **Slack** | `slack`: `/conversations`, `/users`, `/chat/postMessage` | `slack`: `/conversations.list`, `/users.list`, `/chat.postMessage` |
| **Discord** | `discord`: `/guilds`, `/guilds/{id}/channels`, `/channels/{id}/messages` | `discord`: `/users/@me/guilds`, `/guilds/{id}/channels`, `/channels/{id}/messages` |
| **Notion** | `notion`: `/search`, `/databases/{id}/query`, `/pages` | `notion`: the same |
| **Google Sheets** | `google_sheets`: `/spreadsheets/{id}/values/{range}` | `google_sheets`: the same |
| **Google Docs** | `google_docs`: `/documents/{id}` | `google_docs`: the same |
| **Google Slides** | `google_slides`: `/presentations/{id}` | `google_slides`: the same |
| **LinkedIn** | `linkedin`: `/userinfo`, `/ugcPosts` | `linkedin`: the same |
| **HubSpot** | `hubspot`: `/contacts`, `/companies`, `/deals` | `hubspot`: `/crm/v3/objects/contacts`, `/crm/v3/objects/companies`, `/crm/v3/objects/deals` |
| **Airtable** | `airtable`: `/bases`, `/bases/{id}/records/{table}` | `airtable`: `/meta/bases`, `/{baseId}/{table}` |
| **Microsoft** | `microsoft`: `/mail/messages`, `/calendar/events`, `/drive/root/children`, `/teams` | `microsoft`: `/me/messages`, `/me/events`, `/me/drive/root/children`, `/me/joinedTeams` |
| **Gmail** | `composio_gmail`: `/users/me/messages` | `google_gmail`: the same |
| **Google Drive** | `composio_drive`: `/files` | `google_drive`: the same |
| **Google Calendar** | `composio_calendar`: `/calendars/primary/events` | `google_calendar`: the same |
| **Stripe** | `composio_stripe`: `/customers`, `/charges`, `/subscriptions` | `stripe`: the same |
| **Salesforce** | `composio_salesforce`: `/query`, `/sobjects/{type}` | `salesforce`: the same |
| **GitHub** | Not from a backend (404) | `github`: `/user/repos`, `/repos/{owner}/{repo}/issues`. Clone, push and PRs: `blink skills get github` |
| **Jira** | Not from a backend (404) | `jira`: `/myself`, `/issue/{key}`, `/search/jql` |
| **Linear** | Not from a backend (404) | `linear`: a GraphQL query in place of the path |

Plus 20+ more. `blink connector providers` lists the names for the CLI. The project's Connectors page shows the name and a first call for a backend.

## CLI Examples

```bash
# Slack: list channels
blink connector exec slack /conversations.list GET

# Notion: search pages
blink connector exec notion /search POST '{"query":"meeting notes"}'

# Google Sheets: read data
blink connector exec google_sheets "/spreadsheets/SHEET_ID/values/Sheet1!A1:D10" GET

# HubSpot: list contacts
blink connector exec hubspot /crm/v3/objects/contacts GET '{"limit":50}'

# Salesforce: SOQL query
blink connector exec salesforce /query GET '{"q":"SELECT Id,Name FROM Account LIMIT 10"}'
```

**CLI syntax**: `blink connector exec <provider> <endpoint> [method] [params]`

LinkedIn and X (Twitter) also have commands of their own: `blink linkedin --help`, `blink twitter --help`.

## Method Path Rules

1. **Paths start with `/`** — `/users` not `users`
2. **Dynamic IDs go in the path** — `/channels/${channelId}/messages`
3. **Provider IDs use underscores** — `google_drive`, `google_calendar`, `google_sheets`
4. **GET params** become query parameters; **POST params** become JSON body
5. **Invalid JSON in CLI params hard-fails (exit 1)** — bad JSON used to silently send `{}`. If you see `Invalid JSON for params: ...`, fix the quoting (put the JSON in single quotes).

**Google Ads** (`composio_googleads`) has rules of its own, for reports and for campaigns: `blink skills get connectors --ref google-ads`.

## Error Codes

| Code | Meaning |
|------|---------|
| `CONNECTOR_NOT_CONNECTED` | Nobody has connected an account: `blink connector connect <service>` |
| `CONNECTOR_ACCOUNT_NOT_FOUND` | The call named an `account_id` nobody connected. Use the ID of a connected account |
| `CONNECTOR_ACCOUNT_CONFLICT` | The call named two different accounts. Pass `account_id` once |
| `CONNECTOR_ACCOUNT_MISPLACED` | On `/v1`, `account_id` stood inside `params`. Move it to the top level of the body |
| `CONNECTOR_ACCOUNT_WRONG_ROUTE` | The named account works, but not on this older route. Call `/v1/connectors/{provider}/execute`, as the hint says |
| `CONNECTOR_DISABLED` | Switched off for this project: `blink connector on <service>`, after you told the user whose account it opens |
| `MISSING_SCOPE` | Reconnect with additional permissions |
| `*_API_ERROR` | Upstream API error (e.g. `SLACK_API_ERROR`) |

Token refresh is handled automatically by Blink backend.
