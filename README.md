# Blink Cloud for Grok Build (formerly Cursor), Claude Code, and Codex

**The agentic cloud.** Your agent writes the app. Blink Cloud runs it.

This plugin teaches your coding agent to use Blink Cloud and gives it the tools: a database, sign-in, files, a backend, jobs, custom domains and hosting for any codebase, without leaving your editor.

[Blink Cloud](https://cloud.blink.new) · [Documentation](https://cloud.blink.new/docs) · [CLI](https://www.npmjs.com/package/@blinkdotnew/cli) · [SDK](https://www.npmjs.com/package/@blinkdotnew/sdk) · [MCP Package](https://www.npmjs.com/package/@blinkdotnew/mcp)

## What You Get

| Capability | What It Does |
|------------|-------------|
| **Database** | SQLite per project — create tables, query, migrate |
| **Auth** | Google, GitHub, Apple, Microsoft, email/password — toggle on with one command |
| **Storage** | File uploads, private or public |
| **Backend** | Your own API in TypeScript, written with Hono — no server to run |
| **Hosting** | Static site hosting with SSL on `*.blinkpowered.com` |
| **Queue** | Background tasks + cron scheduling — built-in job processing |
| **Domains** | Search, buy, renew, move and connect custom domains, and their DNS records |
| **AI Gateway** | More than 500 models behind one key, with the OpenAI and Anthropic SDKs |
| **Realtime** | WebSocket pub/sub for live updates |
| **RAG** | Knowledge base with semantic search |
| **Connectors** | 38 OAuth integrations (Notion, Slack, Discord, Google, etc.) |
| **Notifications** | Email and SMS delivery |

## Quick Setup

### 1. Get Your API Key

Sign up at [cloud.blink.new](https://cloud.blink.new), then do one of these:

- Ask your agent to sign in to Blink. It shows you a link and a code (`blink_login`), from any computer or cloud, so you can leave `BLINK_API_KEY` out of the config below. `npx @blinkdotnew/cli@latest login` does the same, and the MCP server uses that login too.
- Create a key on the [API keys](https://cloud.blink.new/api-keys) page and put it in `BLINK_API_KEY`. It wins over a saved login.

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

**Grok Build (formerly Cursor)**: install from its marketplace, or add this to `.cursor/mcp.json` in your project. The app and `grok` in the terminal both read that file:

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

### Skills (1)

- **blink** — When to use Blink Cloud, and how to load the guide for each topic: database, auth, storage, AI, backend, queue, deploy, domains and the rest

The guides themselves are not copied onto your computer, where they would go out of date. Your agent reads them from the tool it uses, always in the matching version: `blink skills get <topic>` in the CLI, `blink_guide` in the MCP server, or [blink.new](https://blink.new/.well-known/skills.json).

### Agents (4)

Specialized subagents that can be delegated to for focused work (Claude Code + Grok Build):

- **full-stack-builder** — Builds complete apps end-to-end on Blink
- **frontend-developer** — UI components, layouts, styling, routing
- **backend-developer** — Database schema, backend routes, auth, queues, integrations
- **verifier** — Code review: bugs, imports, types, security, deploy readiness

### Rules

Persistent coding rules that ensure correct Blink SDK usage, database patterns, and deployment practices. Applied automatically when building on Blink.

### MCP Tools (257)

257 tools across 49 categories for programmatic platform management. Every one by name: [mcp/README.md](mcp/README.md#tools-257).

| Category | Tools |
|----------|-------|
| Project | create, list, get, update, delete, publishable key |
| Database | SQL queries, schema inspection, export, restore, CSV import, staging |
| Data spaces | list, create, connect, disconnect, rename, delete |
| Auth | get config, set config (providers, BYOC) |
| Backend | deploy, status, logs |
| Environment | list, set, delete secrets |
| Deploys | deploy a folder, list, roll back, make a preview live |
| Hosting | status, activate, deactivate, reactivate |
| Domains | list, add, verify, remove, search, connect, buy, renew, move, owner, DNS records |
| Queue | enqueue, cancel, schedules, named queues, stats, dead tasks |
| Workspace | list, create, switch, members, credits, usage, security, CORS |
| Plan and billing | plan, upgrade, link to end or keep it, invoices, pay one, purchases, billing details, cards |
| AI Gateway | find a model; text, image, video, speech, transcription, embeddings, reranking, decisions; calls and spending; batches; presets; balance; rules, labels, exports and apps; phone calls |
| Storage | upload, download, list, get URL, move, rename, make public or private, delete |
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
blink deploy ./dist --prod   # live for everyone, Starter plan or higher
```

See [@blinkdotnew/cli on npm](https://www.npmjs.com/package/@blinkdotnew/cli).

## Links

- [Blink Cloud](https://cloud.blink.new) — Sign up and open the console
- [Documentation](https://cloud.blink.new/docs)
- [MCP Package](https://www.npmjs.com/package/@blinkdotnew/mcp)
- [CLI Package](https://www.npmjs.com/package/@blinkdotnew/cli)
- [SDK Package](https://www.npmjs.com/package/@blinkdotnew/sdk)

## License

MIT
