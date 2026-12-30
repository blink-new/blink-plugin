# AGENTS.md — blink-plugin

Blink plugin for Cursor, Claude Code, and Codex. Build and host full-stack apps with managed database, auth, storage, backend, queue, and custom domains.

**Public repo**: [github.com/blink-new/blink-plugin](https://github.com/blink-new/blink-plugin)

## Structure

```
.cursor-plugin/plugin.json    Cursor manifest (skills + rules + MCP)
.claude-plugin/plugin.json    Claude Code manifest (skills + MCP; `agents/` is found by itself, and naming it breaks the install)
.claude-plugin/marketplace.json  Lets Claude Code and Codex install the plugin straight from this repo
.codex-plugin/plugin.json     Codex manifest (skills + MCP)
mcp.json                      MCP server config (STDIO: npx @blinkdotnew/mcp)
mcp/                          MCP server npm package (@blinkdotnew/mcp)
  src/index.ts                STDIO entry — registers all tools
  src/lib/api.ts              HTTP client (blink.new + core.blink.new)
  src/lib/login.ts            The key `blink login` saved
  src/tools/                  Tool definitions, one file per category; index.ts is the list of all
  src/*.test.ts               bun test; docs.test.ts keeps every count and tool name in the docs true
skills/                       15 SKILL.md files for agent domain knowledge (`blink` routes to the rest)
mcp/guides/                   The guides of the blink CLI, copied from npm. Never edit them here (see Guides)
scripts/                      sync-guides.mjs, lint-skills.mjs, sync-skill-blocks.mjs (see Skills)
agents/                       4 agent personas (Claude Code subagents, also works in Cursor)
rules/                        Persistent coding rules (.mdc for Cursor)
.claude/rules/                Same rules as .md for Claude Code
assets/                       logo.svg
```

## npm Packages

| Package            | Version | Repo                     | Auto-publish                                    |
| ------------------ | ------- | ------------------------ | ----------------------------------------------- |
| `@blinkdotnew/mcp` | 1.5.x   | `blink-new/blink-plugin` | Push to main + bump `mcp/package.json`          |
| `@blinkdotnew/cli` | 0.6.x   | `blink-new/blink-sdk`    | Push to main + bump `packages/cli/package.json` |
| `@blinkdotnew/sdk` | 2.4.x   | `blink-new/blink-sdk`    | Push to main + bump `packages/sdk/package.json` |

## Publishing MCP

Automated via `.github/workflows/publish-mcp.yml`. Fires on push to `main` when `mcp/package.json` changes.

Auth: OIDC Trusted Publisher. Configured on npmjs.com for `blink-new/blink-plugin` + `publish-mcp.yml` + environment `npm`. No npm token is stored or needed. Renaming the repository, the file or the environment breaks the release.

- **Rehearse a release** after changing the workflow or a setting at npm: `gh workflow run publish-mcp.yml -R blink-new/blink-plugin -f dry_run=true`. It builds, starts the server, packs and lets npm accept the run, and publishes nothing.
- **The publishing job installs no dependency.** Whatever runs in it can publish in our name, so it gets our code and the finished `dist` from the build job.

## MCP Tools (132)

30 tool categories, all STDIO transport. By name, with one line each: `mcp/README.md`.

| Category      | Tools                                                                                                                                     |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Guides        | `blink_guide`                                                                                                                             |
| Account       | `blink_needs_person_status`                                                                                                         |
| Project       | `blink_project_start` (no account), `_claim`, `_list`, `_create`, `_get`, `_update`, `_delete`, `_keys`                                                                    |
| Env           | `blink_env_list`, `_set`, `_delete`                                                                                                       |
| Backend       | `blink_backend_deploy`, `_status`, `_logs`, `_requests`, `_deploys`, `_redeploy`, `_download`, `_set`, `_domain` |
| Watching      | `blink_logs`, `blink_analytics` |
| Database      | `blink_db_query`, `_schema`                                                                                                               |
| Data spaces   | `blink_data_space_list`, `_create`, `_connect`, `_disconnect`, `_rename`, `_delete`                                                       |
| Auth          | `blink_auth_get_config`, `_set_config`                                                                                                    |
| Deploys       | `blink_deploy`, `blink_deployments`, `blink_rollback`, `blink_promote`                                                                    |
| Hosting       | `blink_hosting_status`, `_activate`, `_deactivate`, `_reactivate`, `_plan`, `_traffic`, `_set` |
| Domains       | `blink_domains_list`, `_add`, `_verify`, `_set`, `_remove`, `_search`, `_purchase`, `_connect`, `_my`, `_renew`, `_auto_renew`, `_transfer_in`, `_transfer_out`, `_contact`, `_owner`, `_dns_list`, `_dns_change`, `_order`, `blink_purchases` |
| Email         | `blink_email_domains`, `_domain_add`, `_domain_verify`, `_domain_set`, `_domain_remove`, `_sender`, `_test`, `_sent`, `_look` |
| Queue         | `blink_queue_enqueue`, `_schedule`, `_list`, `_stats`, `_cancel`, `_get`, `_rerun`, `_schedules`, `_schedule_run`, `_schedule_pause`, `_schedule_resume`, `_schedule_delete`, `_dlq`, `_dlq_retry`, `_dlq_delete`, `_create_queue`, `_list_queues`, `_delete_queue` |
| Workspace     | `blink_workspace_list`, `_create`, `_switch`, `_members`, `_invite`, `blink_credits`, `blink_usage`, `blink_security_get`, `_set`, `blink_cors_get`, `_set` |
| AI Gateway    | `blink_ai_text`, `_image`, `_image_edit`, `_video`, `_animate`, `_speech`, `_transcribe`, `_call`, `_call_status`                         |
| Storage       | `blink_storage_list`, `_url`, `_delete`                                                                                                   |
| Realtime      | `blink_realtime_publish`, `_presence`, `_messages` |
| RAG           | `blink_rag_search`, `_collections`                                                                                                        |
| Notifications | `blink_notify_email`, `blink_sms_send`                                                                                                    |
| Connectors    | `blink_connector_exec`, `_linked`, `_status`                                                                                              |
| Web           | `blink_web_search`, `_fetch`                                                                                                              |
| Phone         | `blink_phone_list`, `_buy`, `_release`                                                                                                    |
| Versions      | `blink_versions_list`, `_save`, `_restore`                                                                                                |

## Guides

The text that teaches an agent Blink Cloud has one source: `packages/cli/guides` in [blink-sdk](https://github.com/blink-new/blink-sdk), published inside `@blinkdotnew/cli`. `mcp/guides` is a copy of the version in `mcp/guides/source.json`, so an agent with only the MCP server reads what `blink skills get` prints.

- **To change a guide, change it in blink-sdk.** `.github/workflows/guides.yml` brings a new CLI release here as a PR (daily, or run it by hand) and fails a PR that edits the copy. `publish-mcp.yml` refuses to publish while the copy is behind the published CLI, so release the CLI first.
- An agent finds them four ways: the tool `blink_guide`, the server's `instructions`, the resources `skill://<name>/SKILL.md`, and the MCP skills extension ([SEP-2640](https://modelcontextprotocol.io/seps/2640-skills-extension): `skills/list`, `skills/get`), in `mcp/src/lib/skills-extension.ts`. The SDK has no helper for the extension yet.
- The remote server on blink.new does the same in auto-engineer, `src/lib/mcp-oauth/guides.ts`. Change both together.
- `guides.test.ts` fails when a guide names a tool this server doesn't have.

## Skills (15)

| Skill              | Covers                                                       |
| ------------------ | ------------------------------------------------------------ |
| `blink`            | Signpost: connect (CLI/SDK/MCP), keys, error recovery, which skill to load |
| `blink-full-stack` | End-to-end: create → auth → DB → backend → deploy → domain  |
| `blink-database`   | SQL CRUD, schema, migrations, SDK methods                    |
| `blink-auth`       | Managed + headless modes, providers, BYOC, email sign-up settings, security policy |
| `blink-backend`    | Hono server, CF Workers, env vars, deployment                |
| `blink-storage`    | Upload/download, CDN URLs, SDK methods                       |
| `blink-queue`      | Background tasks, cron, DLQ, named queues                    |
| `blink-deploy`     | Build pipeline, preview vs production, going back            |
| `blink-domains`    | Custom domains, DNS, SSL, purchase                           |
| `blink-ai`         | AI gateway — one address and key, OpenAI and Anthropic SDKs  |
| `blink-realtime`   | WebSocket pub/sub, channels, events                          |
| `blink-rag`        | Knowledge base, semantic search, document upload             |
| `blink-notifications` | Email, SMS, phone numbers                                 |
| `blink-connectors` | OAuth integrations (40+ providers), exec calls               |
| `blink-github`     | GitHub clone, push, PR, issues via Blink GitHub App          |

### Generated blocks — never edit by hand

Text between `<!-- BEGIN GENERATED: … -->` and `<!-- END GENERATED: … -->` (each skill's Troubleshooting, the `blink` skill's index) is rendered by auto-engineer from its error registries and served at `https://blink.new/.well-known/agent-skills/<name>/SKILL.md`. `node scripts/sync-skill-blocks.mjs` copies those blocks here; the `Skills` workflow fails a PR when they differ (`--check`) and opens a sync PR daily. So after auto-engineer changes an error registry or a skill description, `check` is red on main and on `skills/` PRs until that sync PR merges (run the workflow by hand to get it sooner; close and reopen the bot PR to run its own check). Edit everything outside the markers here — auto-engineer copies this repo's skills to blink.new (`sync-agent-skills.yml`) and re-renders the blocks.

`node scripts/lint-skills.mjs` checks each SKILL.md against the Agent Skills spec (name = folder, description ≤1024 chars, <500 lines).

## Agents (4)

| Agent               | Role                                                         |
| ------------------- | ------------------------------------------------------------ |
| `full-stack-builder`| Complete app build: project → auth → DB → backend → deploy   |
| `frontend-developer`| UI, components, layouts, routing, styling                    |
| `backend-developer` | Database, backend routes, auth config, queues, integrations  |
| `verifier`          | Code review: bugs, imports, types, security, deploy readiness|

## Rules (1)

`blink-project.mdc` — Persistent coding rules for SDK init, database patterns, backend conventions, secret management. Same content in `.claude/rules/blink-project.md` for Claude Code.

## Auth

MCP tools authenticate with a workspace API key (`blnk_ak_*`): `BLINK_API_KEY`, else the default profile `blink login` saved in `~/.config/blink/config.toml` (`mcp/src/lib/login.ts`, read on every call). A client that can't fill `${BLINK_API_KEY}` passes that text on as it is, so it counts as not set. The API client in `mcp/src/lib/api.ts` sends it as `Authorization: Bearer` header. Routes on blink.new accept workspace keys via `verifyIdToken` wrapper in `adminUserService.ts`.

Tools that call core.blink.new for one project (storage, rag, realtime, notifications) go through `projectResourcesRequest`, which first resolves the project's **data space** (`GET /api/projects/{id}/data-space?only=id` → `{ dataSpaceId, linked }`; apps in one workspace can share one) and uses `dataSpaceId` for both the secret-key reveal and the core URL. Core does not resolve it, and a linked app's own id reaches its own empty data. The answer is cached for 30 seconds, since the app can connect or disconnect during a session. Only a 404 (a blink.new without data spaces) falls back to the project id; 401/403/5xx fail.

## Keeping tools true to the server

- **Put an id into a path only with** at`/api/projects/${projectId}/secrets/${secretId}` (`mcp/src/shared/api-path.ts`), never with a plain template or `encodeURIComponent`. `..` has nothing to encode and leads to the route above, so `DELETE …/secrets/..` was `DELETE` of the project. A name a person chose goes in as `new FreeName(name)`. `paths.test.ts` tries every tool with ids that are none. The file is the CLI's (blink-sdk `packages/cli/src/shared/`), letter for letter: change it there first.
- **Read the route before you write a body.** The queue reads `queue`, `delay`, `retries`, `timeout` and `timezone` only from `options`; `/api/domains/connect` takes an id, not a name; `/api/v1/phone-numbers` takes an exact number.
- **A plan claim names the lowest plan that works** ("Needs the Starter plan or higher"), from `src/lib/tiers/capabilities.ts` and `blink-apis/api/middleware/project-auth.ts` in auto-engineer. Say nothing where the server asks for no plan.
- **An error keeps everything** (`lib/answer.ts`): `structuredContent.error` holds `code`, `hint`, `fix`, `docs`, `request_id`, `retryable`, `status` and `details`. Let the `ApiError` through; a new `Error` around it loses them.
- **A refusal with `needs_person`** (the page a person opens) becomes an ordinary answer there too, so no tool handles it. The agent shows the link and asks `blink_needs_person_status`.
- **A tool that buys** spreads `purchaseInput` into its schema and buys only what `agreedPurchase` returns (`lib/purchase.ts`): the price first, then `confirm`, the price the user agreed to and the id from the first answer. Where the server compares the price itself (`max_price_usd`, as for domains), `agreed` does without a second quote, so a call that is repeated after it worked is answered with the purchase and not with "taken".
- **A tool that spends the plan's credits** spreads `creditInput` and starts with `priceFirst` (`lib/credits.ts`): the price first, then `confirm` and the price the user agreed to. Send the price along where the route takes it.
- **A tool that waits** spreads `waitInput` and asks through `askUntil` (`lib/wait-until.ts`): at most 50 seconds a call, because clients end a call after a minute.
- **What an app's users sent or wrote** (`blink_logs`, `blink_email_sent`, realtime messages) comes a page at a time, and addresses only when the call names them.
- **A secret a tool needs** (a domain's transfer code) comes from a file of the project (`fileToSend`), so it stays out of the conversation, and is in no answer.
- **A tool that does what can't be undone** spreads `confirmInput` and starts with `confirmed('This deletes …', input)` (`lib/confirm.ts`).
- **A tool that takes something live away refuses first** and names the input that allows it (`replaceDeployedSite`, `moveFromOtherProject`).
- Builder versions (`blink_versions_*`) are not site deployments (`blink_deployments`, `blink_rollback`). Don't mix the words.

## Files shared with the CLI

`mcp/src/shared/` is `packages/cli/src/shared/` of `@blinkdotnew/cli`, letter for letter: which files a deploy uploads and which it never does, how it sends them, which deployment a rollback means. **Never edit them here.** Change them in the CLI's repo (blink-new/blink-sdk), release the CLI, then run `node mcp/scripts/sync-cli-files.mjs`. CI runs it with `--check` against the CLI on npm.

**A tool that reads or writes a file on the computer asks `mcp/src/lib/project-folder.ts` where**, never `readFile(input.file)`: `folderToSend` for a folder, `fileToSend` for one file, `fileToWrite` for a file it saves. They keep to the project, also behind a link, and to files that aren't hidden, because a web page or a log line can talk an agent into a path. Reading a picture for an AI call goes by its bytes instead (`lib/media.ts`). The project is `BLINK_PROJECT_DIR`, else what the client has open (MCP roots), else where the server was started; never the home folder or one above it.

## Adding a New Tool

1. Create or edit a file in `mcp/src/tools/`
2. Export tools as `{ name: { description, inputSchema (Zod), execute } }`
3. Import and spread into `allTools` in `mcp/src/tools/index.ts`
4. Add it to `mcp/README.md` and change the counts; `bun test` in `mcp/` says which
5. Bump the version in `mcp/package.json` and `mcp/src/index.ts`
6. Run `bun test`, then `npm run build` to verify
7. Commit + push → auto-publishes

## Marketplace Submission

- **Cursor**: Submit repo URL at [cursor.com/marketplace/publish](https://cursor.com/marketplace/publish)
- **Claude Code**: Submit at [claude.ai/settings/plugins/submit](https://claude.ai/settings/plugins/submit)
- **Codex**: Submit to official Codex plugin directory (coming soon)
