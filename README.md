# Blink Cloud for Cursor, Claude Code, and Codex

**The agentic cloud.** Your agent writes the app. Blink Cloud runs it.

This plugin teaches your coding agent to use Blink Cloud and gives it the tools: a database, sign-in, files, a backend, jobs, custom domains and hosting for any codebase, without leaving your editor.

[Blink Cloud](https://developers.blink.new) · [Documentation](https://blink.new/docs/cloud) · [CLI](https://www.npmjs.com/package/@blinkdotnew/cli) · [SDK](https://www.npmjs.com/package/@blinkdotnew/sdk) · [MCP Package](https://www.npmjs.com/package/@blinkdotnew/mcp)

## What You Get

| Capability | What It Does |
|------------|-------------|
| **Database** | SQLite per project — create tables, query, migrate |
| **Auth** | Google, GitHub, Apple, Microsoft, email/password — toggle on with one command |
| **Storage** | File uploads, private or public |
| **Backend** | Your own API in TypeScript, written with Hono — no server to run |
| **Hosting** | Static site hosting with SSL on `*.blinkpowered.com` |
| **Queue** | Background tasks + cron scheduling — built-in job processing |
| **Domains** | Search, purchase, and connect custom domains |
| **AI Gateway** | More than 500 models behind one key, with the OpenAI and Anthropic SDKs |
| **Realtime** | WebSocket pub/sub for live updates |
| **RAG** | Knowledge base with semantic search |
| **Connectors** | 38 OAuth integrations (Notion, Slack, Discord, Google, etc.) |
| **Notifications** | Email and SMS delivery |

## Quick Setup

### 1. Get Your API Key

Sign up at [developers.blink.new](https://developers.blink.new), then do one of these:

- Ask your agent to sign in to Blink. It shows you a link and a code (`blink_login`), from any computer or cloud, so you can leave `BLINK_API_KEY` out of the config below. `npx @blinkdotnew/cli@latest login` does the same, and the MCP server uses that login too.
- Create a key on the [API keys](https://developers.blink.new/api-keys) page and put it in `BLINK_API_KEY`. It wins over a saved login.

### 2. Add to Your Editor

**Claude Code**: skills, agents and the MCP server in one plugin:

```bash
claude plugin marketplace add blink-new/blink-plugin
claude plugin install blink@blink
```

**Codex**: skills and the MCP server in one plugin:

```bash
codex plugin marketplace add blink-new/blink-plugin
codex plugin add blink@blink
```

**Cursor**: install from the Cursor Marketplace, or add this to `.cursor/mcp.json` in your project:

```json
{
  "mcpServers": {
    "blink": {
      "command": "npx",
      "args": ["-y", "@blinkdotnew/mcp@latest"],
      "env": { "BLINK_API_KEY": "blnk_ak_..." }
    }
  }
}
```

> **MCP not connecting?** Add the config to your global `~/.cursor/mcp.json` instead of a project file — this resolves PATH issues on most setups.

### 3. Start Building

Ask your agent:

> "Create a new Blink project called my-app with Google auth, a users table, and deploy it"

The agent will use the MCP tools to create the project, configure auth, set up the database, and deploy — all automatically.

## What's Included

### Skills (15)

Skills teach your agent how to use each Blink feature end-to-end:

- **blink** — Start here: how to connect, which key goes where, how to recover from a Blink error, and which skill to load
- **blink-full-stack** — End-to-end guide: scaffold → auth → DB → backend → deploy → domain
- **blink-database** — SQL database operations, schema design, migrations
- **blink-auth** — Authentication providers, managed and headless modes, email sign-up settings, which modules need a signed-in user
- **blink-backend** — Hono server patterns, environment variables, deployment
- **blink-storage** — File uploads, CDN URLs, public/private files
- **blink-queue** — Background tasks, cron schedules, dead letter queue
- **blink-deploy** — Build and deploy pipeline, preview vs production, going back to an earlier deploy
- **blink-domains** — Custom domains, DNS setup, SSL, buying and connecting a domain
- **blink-ai** — AI gateway: one address and key for text, image, video and speech models, with the OpenAI and Anthropic SDKs
- **blink-realtime** — WebSocket pub/sub, channels, presence
- **blink-rag** — Knowledge base, semantic search, document upload
- **blink-notifications** — Email and SMS delivery
- **blink-connectors** — OAuth integrations (38 providers)
- **blink-github** — Clone, push, open PRs and issues through the Blink GitHub App

### Agents (4)

Specialized subagents that can be delegated to for focused work (Claude Code + Cursor):

- **full-stack-builder** — Builds complete apps end-to-end on Blink
- **frontend-developer** — UI components, layouts, styling, routing
- **backend-developer** — Database schema, backend routes, auth, queues, integrations
- **verifier** — Code review: bugs, imports, types, security, deploy readiness

### Rules

Persistent coding rules that ensure correct Blink SDK usage, database patterns, and deployment practices. Applied automatically when building on Blink.

### MCP Tools (111)

111 tools across 23 categories for programmatic platform management. Every one by name: [mcp/README.md](mcp/README.md#tools-111).

| Category | Tools |
|----------|-------|
| Project | create, list, get, update, delete, publishable key |
| Database | query (SQL), list tables, live or staging |
| Data spaces | list, create, connect, disconnect, rename, delete |
| Auth | get config, set config (providers, BYOC) |
| Backend | deploy, status, logs |
| Environment | list, set, delete secrets |
| Deploys | deploy a folder, list, roll back, make a preview live |
| Hosting | status, activate, deactivate, reactivate |
| Domains | list, add, verify, remove, search, connect, page to buy one |
| Queue | enqueue, cancel, schedules, named queues, stats, dead tasks |
| Workspace | list, create, switch, members, credits, usage, security, CORS |
| AI Gateway | text, image, image edit, video, animate, speech, transcribe, call |
| Storage | list, get URL, delete |
| Realtime | publish to channel |
| RAG | search, list collections |
| Notifications | send email, send SMS |
| Connectors | execute, list linked, check status |
| Web | search, fetch URL |
| Agents | list, status, secrets CRUD |
| Phone | list numbers, buy, release |
| Functions | list, get, delete, logs |
| Versions | list, save, restore (only for apps made in the Blink app builder) |

## Companion CLI

For terminal use alongside the MCP tools:

```bash
npm install -g @blinkdotnew/cli
blink login
blink init --name "my-app"
blink deploy ./dist --prod
```

See [@blinkdotnew/cli on npm](https://www.npmjs.com/package/@blinkdotnew/cli).

## Links

- [Blink Cloud](https://developers.blink.new) — Sign up and open the console
- [Documentation](https://blink.new/docs/cloud)
- [MCP Package](https://www.npmjs.com/package/@blinkdotnew/mcp)
- [CLI Package](https://www.npmjs.com/package/@blinkdotnew/cli)
- [SDK Package](https://www.npmjs.com/package/@blinkdotnew/sdk)

## License

MIT
