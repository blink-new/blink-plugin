---
name: blink-connectors
description: OAuth connector system for 38+ third-party services. Execute API calls to Google, Notion, Slack, Discord, GitHub, Stripe, Jira, HubSpot, Salesforce, LinkedIn, and more.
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

## Prerequisites

**A person connects an account in the browser**, on the project's Connectors page: `https://developers.blink.new/project/<project id>/connectors` (`blink open connectors`). They sign in at the service, come back to that page, and switch the connector on for each project that may use it. After that the CLI, MCP and SDK can make API calls.

The page leaves out what a backend can't call: GitHub, Linear, Jira, Zoom, Asana, Calendly, Typeform, Mailchimp, Pipedrive, Attio and Etsy. Connect those at `https://blink.new/settings?tab=connectors`, then switch them on in the Blink app builder: open the project at `https://blink.new`, then **Dashboard > Connectors**.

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
- The IDs: `blink connector status --json`, MCP's `blink_connector_linked`, or the project's Connectors page, `https://developers.blink.new/project/<project id>/connectors`.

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
| **GitHub** | Not from a backend (404) | `github`: `/user/repos`, `/repos/{owner}/{repo}/issues`. Clone, push and PRs: `blink-github` skill |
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

## Method Path Rules

1. **Paths start with `/`** — `/users` not `users`
2. **Dynamic IDs go in the path** — `/channels/${channelId}/messages`
3. **Provider IDs use underscores** — `google_drive`, `google_calendar`, `google_sheets`
4. **GET params** become query parameters; **POST params** become JSON body
5. **Invalid JSON in CLI params hard-fails (exit 1)** — bad JSON used to silently send `{}`. If you see `Invalid JSON for params: ...`, fix the quoting (shell-escape inner double quotes or use `--input @file.json`).

## Google Ads (`composio_googleads`) — reading data

**Every path must start with the API version, and the customer id goes in the PATH, never in the body.** There is no top-level `/search` resource — `/search`, `/googleads/search` and `/searchStream` all 404.

```bash
# Find the customer id
blink connector exec composio_googleads /v23/customers:listAccessibleCustomers GET

# Run a report (GAQL)
blink connector exec composio_googleads /v23/customers/CUSTOMER_ID/googleAds:search POST \
  '{"query":"SELECT campaign.name, metrics.clicks FROM campaign WHERE segments.date DURING LAST_14_DAYS"}'
```

`googleAds:searchStream` works the same way but returns its payload — errors included — wrapped in an array.

### Quota (`RESOURCE_EXHAUSTED`, scope `DEVELOPER`)

A 429 with `rateScope: DEVELOPER` is a cap on Composio's **shared developer token** — pooled across tenants — not on the user's Google Ads account. Nothing the user does to their account fixes it. Honour the `retryDelay` (often 10h+) and surface it to the user rather than retrying into it.

`rateScope: ACCOUNT` means the opposite: that one *is* the user's own account rate limit, and the delay is usually short.

## Google Ads (`composio_googleads`) — writing campaigns

> **The old falsy-stripping workarounds are retired.** Composio's proxy used to
> drop `false`, `0`, `{}` and `[]` from POST bodies
> ([#3324](https://github.com/ComposioHQ/composio/issues/3324)). That was fixed
> upstream on **2026-07-24** and re-verified against the live proxy on
> 2026-07-29. **Send falsy values normally.** Do not build portfolio bidding
> strategies just to avoid `manualCpc: {}`, and do not omit a network setting
> you want off — omitting it means "use account defaults", which is not the same
> as `false`.

1. **Dry-run first with `partialFailure: true` + `validateOnly: true`.** Google
   returns 200 with a `partialFailureError` carrying the full `fieldPathElements`
   list, so you see every bad field at once instead of one error per round trip.
   Flip `validateOnly` to `false` only once the dry-run is clean.

2. **Empty proto markers work inline.** `{ "manualCpc": {} }` satisfies
   `campaign_bidding_strategy` — verified. Portfolio strategies are still the
   right choice when you actually want shared bidding across campaigns, but
   they're no longer a workaround.

3. **`finalUrls` goes at the Asset top level, NOT inside `sitelinkAsset`.** This
   one still holds, but it's plain Google schema, not a proxy quirk:
   `SitelinkAsset` has no `finalUrls` field, so nesting it returns
   `Invalid JSON payload ... Unknown name "finalUrls"`.

4. **v23 requires `containsEuPoliticalAdvertising` on campaign create.** Use the
   string enum: `"containsEuPoliticalAdvertising": "DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING"`.
   Omitting it returns `contains_eu_political_advertising: REQUIRED`.

5. **`networkSettings` booleans are real booleans.** Set them `true` or `false`
   as you mean them. Note Google rejects `targetGoogleSearch: false` on a Search
   campaign with `OPERATION_NOT_PERMITTED_FOR_CONTEXT` — that's Google's rule,
   not a stripped field.

### Debugging recipe

```bash
# Dry-run and read the full error list
blink connector exec composio_googleads /v23/customers/CUSTOMER_ID/campaigns:mutate POST \
  '{"operations":[...],"partialFailure":true,"validateOnly":true}'

# Then: read partialFailureError.details[].errors[].location.fieldPathElements
# to see exactly which field Google rejected, fix it, re-run with validateOnly:false
```

> Prefer `connector exec` (the proxy) over `connector tool-execute` (the native
> tool catalog) for Google Ads. The native path collapses Google's error into an
> opaque `Error executing the tool GOOGLEADS_*` with no field detail.

## Error Codes

| Code | Meaning |
|------|---------|
| `CONNECTOR_NOT_CONNECTED` | User hasn't authorized this provider |
| `CONNECTOR_ACCOUNT_NOT_FOUND` | The call named an `account_id` nobody connected. Use the ID of a connected account |
| `CONNECTOR_ACCOUNT_CONFLICT` | The call named two different accounts. Pass `account_id` once |
| `CONNECTOR_ACCOUNT_MISPLACED` | On `/v1`, `account_id` stood inside `params`. Move it to the top level of the body |
| `CONNECTOR_ACCOUNT_WRONG_ROUTE` | The named account works, but not on this older route. Call `/v1/connectors/{provider}/execute`, as the hint says |
| `CONNECTOR_DISABLED` | Switched off for this project. A person switches it on at `https://developers.blink.new/project/<project id>/connectors`. GitHub, Linear, Jira and the others that page leaves out: see Prerequisites |
| `MISSING_SCOPE` | Reconnect with additional permissions |
| `*_API_ERROR` | Upstream API error (e.g. `SLACK_API_ERROR`) |

Token refresh is handled automatically by Blink backend.

<!-- BEGIN GENERATED: troubleshooting (bun scripts/agent-docs/sync-skill-docs.ts; do not edit by hand) -->
## Troubleshooting

Blink Cloud error bodies carry `code`, `hint`, `docs`, `retryable` and `request_id` beside the `error` text. Do what `hint` says first; fetch `docs` (markdown) for the full fix. Every code: https://blink.new/docs/errors.md
<!-- END GENERATED: troubleshooting -->
