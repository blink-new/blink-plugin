# AGENTS.md — blink-plugin

Blink plugin for Grok Build (formerly Cursor), Claude Code, and Codex. Build and host full-stack apps with managed database, auth, storage, backend, queue, and custom domains.

**Public repo**: [github.com/blink-new/blink-plugin](https://github.com/blink-new/blink-plugin)

## Structure

```
.cursor-plugin/plugin.json    Grok Build manifest, formerly Cursor (skills + rules + MCP)
.claude-plugin/plugin.json    Claude Code manifest (skills + MCP; `agents/` is found by itself, and naming it breaks the install)
.claude-plugin/marketplace.json  Lets Claude Code and Codex install the plugin straight from this repo
.codex-plugin/plugin.json     Codex manifest (skills + MCP)
mcp.json                      MCP server config (STDIO: npx @blinkdotnew/mcp)
mcp/                          MCP server npm package (@blinkdotnew/mcp)
  src/index.ts                STDIO entry — registers all tools
  src/lib/api.ts              HTTP client (blink.new + core.blink.new)
  src/lib/console.ts          Blink Cloud's address (cloud.blink.new), in no other file
  src/lib/login.ts            The key `blink login` saved
  src/tools/                  Tool definitions, one file per category; index.ts is the list of all
  src/*.test.ts               bun test; docs.test.ts keeps every count and tool name in the docs true
skills/                       1 SKILL.md file: when to use Blink, and how to load a guide (see Skills)
mcp/guides/                   The guides of the blink CLI, copied from npm. Never edit them here (see Guides)
scripts/                      sync-guides.mjs (see Guides)
agents/                       4 agent personas (Claude Code subagents, also works in Grok Build)
rules/                        Persistent coding rules (.mdc for Grok Build)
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

## MCP Tools (257)

49 tool categories, all STDIO transport. By name, with one line each: `mcp/README.md`.

| Category      | Tools                                                                                                                                     |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Guides        | `blink_guide`, `blink_submit_feedback`                                                                                                    |
| Account       | `blink_login`, `blink_logout`, `blink_whoami`, `blink_account_get`, `_update`, `_delete`, `blink_connected_apps`, `blink_connected_app_disconnect`, `blink_ai_app_allow`, `blink_needs_person_status` |
| Support       | `blink_support_open`, `_list`, `_get`, `_reply`, `_solve` (facts about the account, files and the person's own tickets take `admin`) |
| Project       | `blink_project_start` (no account), `_claim`, `_shared_link`, `_list`, `_create`, `_get`, `_update`, `_move`, `_delete`, `_export`, `_keys`, `_keys_list`, `_keys_rotate`, `_webhook_secret`                                                                    |
| Project team  | `blink_project_team_list`, `_invite`, `_change` |
| App users     | `blink_users_list`, `_get`, `_add`, `_action`, `_delete` |
| Env           | `blink_env_list`, `_set`, `_reveal`, `_import`, `_export`, `_delete`                                                                                                       |
| Backend       | `blink_backend_deploy`, `_status`, `_logs`, `_requests`, `_deploys`, `_redeploy`, `_download`, `_set`, `_domain` |
| Watching      | `blink_logs`, `blink_analytics` |
| Database      | `blink_db_query`, `_create`, `_schema`, `_table_change`, `_export`, `_restore`, `_kept`, `_import_csv`, `_staging`, `_staging_apply`, `_staging_copy_rows`, `_staging_delete` |
| API keys      | `blink_api_key_list`, `_log`, `_create`, `_update`, `_delete`, `_permission`, `_allow_network`                                            |
| Data spaces   | `blink_data_space_list`, `_create`, `_connect`, `_disconnect`, `_rename`, `_delete`                                                       |
| Auth          | `blink_auth_get_config`, `_set_config`                                                                                                    |
| Connections   | `blink_auth_brand`, `blink_auth_credentials_set`, `_remove`, `blink_security_check`, `_table`, `_rls`, `_apply` |
| Connector accounts | `blink_connector_accounts`, `_connect`, `_switch`, `_disconnect` |
| GitHub link   | `blink_github_link`, `_branch`, `_sync`, `_auto_push`, `_unlink` |
| Deploys       | `blink_deploy`, `blink_go_live_status`, `blink_deployments`, `blink_rollback`, `blink_promote`                                                                    |
| Hosting       | `blink_hosting_status`, `_activate`, `_deactivate`, `_reactivate`, `_plan`, `_traffic`, `_set` |
| Domains       | `blink_domains_list`, `_add`, `_set_dns`, `_verify`, `_set`, `_remove`, `_search`, `_purchase`, `_connect`, `_my`, `_renew`, `_auto_renew`, `_transfer_in`, `_transfer_out`, `_contact`, `_owner`, `_dns_list`, `_dns_change`, `_order`, `blink_purchases` |
| Email         | `blink_email_domains`, `_domain_add`, `_domain_verify`, `_domain_set`, `_domain_remove`, `_sender`, `_test`, `_sent`, `_look` |
| Queue         | `blink_queue_enqueue`, `_schedule`, `_list`, `_stats`, `_cancel`, `_get`, `_rerun`, `_schedules`, `_schedule_run`, `_schedule_pause`, `_schedule_resume`, `_schedule_delete`, `_dlq`, `_dlq_retry`, `_dlq_delete`, `_create_queue`, `_list_queues`, `_delete_queue` |
| Workspace people | `blink_workspace_members`, `_invite`, `_invitation`, `_invite_link`, `_member_change`, `_update`, `_hand_over`, `_leave`, `_delete` |
| Workspace     | `blink_workspace_list`, `_create`, `_switch`, `blink_credits`, `blink_usage`, `blink_security_get`, `_set`, `blink_cors_get`, `_set` |
| Balances      | `blink_credits_buy`, `blink_credits_reload`, `blink_ai_balance_add`, `blink_ai_balance_reload`, `blink_project_credits` |
| Plan and billing | `blink_plan`, `_upgrade`, `_link`, `blink_billing_invoices`, `_purchases`, `_pay`, `_details`, `_cards` |
| Storage       | `blink_storage_list`, `_upload`, `_download`, `_url`, `_move`, `_delete`                                                                  |
| Realtime      | `blink_realtime_publish`, `_presence`, `_messages` |
| RAG           | `blink_rag_search`, `_collections`, `_collection_create`, `_collection_delete`, `_documents`, `_upload`, `_document_delete`                                                                                                        |
| AI models     | `blink_ai_text`, `_image`, `_image_edit`, `_video`, `_animate`, `_video_status`, `_speech`, `_transcribe`, `_call`, `_call_status`          |
| AI gateway    | `blink_ai_models`, `_embed`, `_rerank`, `_decide`, `_extract`, `_realtime_secret`, `_request`, `_history`, `_sessions`, `_spend`, `_charts`, `_batch_create`, `_batches`, `_batch_results`, `_batch_cancel`, `_batch_delete`, `_presets`, `_preset_save`, `_preset_restore`, `_preset_delete`, `_balance` |
| AI, whole workspace | `blink_ai_rules`, `_rules_set`, `_labels`, `_exports`, `_apps`. Changes need a key with the `admin` permission |
| Notifications | `blink_notify_email`, `blink_sms_send`                                                                                                    |
| Connectors    | `blink_connector_exec`, `_linked`, `_status`                                                                                              |
| Web           | `blink_web_search`, `_fetch`, `_scrape`                                                                                                              |
| Phone         | `blink_phone_list`, `_search`, `_buy`, `_label`, `_release`                                                                                                    |
| Versions      | `blink_versions_list`, `_save`, `_restore`                                                                                                |

## Guides

The text that teaches an agent Blink Cloud has one source: `packages/cli/guides` in [blink-sdk](https://github.com/blink-new/blink-sdk), published inside `@blinkdotnew/cli`. `mcp/guides` is a copy of the version in `mcp/guides/source.json`, so an agent with only the MCP server reads what `blink skills get` prints. The head of `skills/blink` comes from the same package.

- **To change a guide, change it in blink-sdk.** `.github/workflows/guides.yml` brings a new CLI release here as a PR (daily, or run it by hand) and fails a PR that edits the copy. `publish-mcp.yml` refuses to publish while the copy is behind the published CLI, so release the CLI first.
- An agent finds them four ways: the tool `blink_guide`, the server's `instructions`, the resources `skill://<name>/SKILL.md`, and the MCP skills extension ([SEP-2640](https://modelcontextprotocol.io/seps/2640-skills-extension): `skills/list`, `skills/get`), in `mcp/src/lib/skills-extension.ts`. The SDK has no helper for the extension yet.
- The remote server on blink.new does the same in auto-engineer, `src/lib/mcp-oauth/guides.ts`. Change both together.
- `guides.test.ts` fails when a guide names a tool this server doesn't have.

## Skills (1)

`skills/blink/SKILL.md` says when to use Blink and how to load a guide, and nothing else. Its head comes from the CLI's page (the one `blink agent setup` installs). Its text is edited here: an installed page names one version of the CLI, so it loads the guides that are in this repository and not whatever is newest that day, and it sends nobody to a web address for them. `scripts/sync-guides.mjs` writes the head and the version with each CLI release, and raises the plugin's version in the three manifests, because an agent updates a plugin only then, and the check fails when they differ. Until that PR is merged, a new install loads the guides of the release before. The agents and the rule in this repository follow the same idea: how to work, and which guide to load, but no command, option or SDK call of a topic.

## Agents (4)

| Agent               | Role                                                         |
| ------------------- | ------------------------------------------------------------ |
| `full-stack-builder`| Complete app build: project → auth → DB → backend → deploy   |
| `frontend-developer`| UI, components, layouts, routing, styling                    |
| `backend-developer` | Database, backend routes, auth config, queues, integrations  |
| `verifier`          | Code review: bugs, imports, types, security, deploy readiness|

## Rules (1)

`blink-project.mdc` — Load the guide before you write Blink code, and the few rules that always hold. Same content in `.claude/rules/blink-project.md` for Claude Code.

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
- **A link that ends in a decision** (keeping the plan, or a card that was there already) takes `askedInput` and runs in `answeredBy(code, …)` (`lib/person.ts`): the next call sends the id of that very step back as `asked`, or the person would be asked again. A permission's link is another step and sends nothing back.
- **A tool that spends the plan's credits** spreads `creditInput` and starts with `priceFirst` (`lib/credits.ts`): the price first, then `confirm` and the price the user agreed to. Send the price along where the route takes it.
- **A tool that waits** spreads `waitInput` and asks through `askUntil` (`lib/wait-until.ts`): at most 50 seconds a call, because clients end a call after a minute.
- **What an app's users sent or wrote** (`blink_logs`, `blink_email_sent`, realtime messages) comes a page at a time, and addresses only when the call names them.
- **A secret a tool needs** (a domain's transfer code) comes from a file of the project (`fileToSend`), so it stays out of the conversation, and is in no answer.
- **The login** (`lib/login.ts`, `lib/device-login.ts`) is the CLI's: the same `config.toml` and `login.json`, so both are signed in and switched together. Change the format in both repos or in none. A tool that changes the login calls `workWith()`, which also drops the project keys looked up with the one before. No answer of a tool ever holds a key: `blink_api_key_create` saves the new one in `~/.config/blink/new-keys/` and answers with the path.
- **A bare 401 of blink.new** is asked about at `/api/v1/me` once (`appRequest`), so a paused key or a new network says so.
- **A tool that does what can't be undone** spreads `confirmInput` and starts with `confirmed('This deletes …', input)` (`lib/confirm.ts`).
- **A tool that takes something live away refuses first** and names the input that allows it (`replaceDeployedSite`, `moveFromOtherProject`).
- Builder versions (`blink_versions_*`) are not site deployments (`blink_deployments`, `blink_rollback`). Don't mix the words.

## Files shared with the CLI

`mcp/src/shared/` is `packages/cli/src/shared/` of `@blinkdotnew/cli`, letter for letter: which files a deploy uploads and which it never does, how it sends them, which deployment a rollback means. **Never edit them here.** Change them in the CLI's repo (blink-new/blink-sdk), release the CLI, then run `node mcp/scripts/sync-cli-files.mjs`. CI runs it with `--check` against the CLI on npm.

**A tool that reads or writes a file on the computer asks `mcp/src/lib/project-folder.ts` where**, never `readFile(input.file)`: `folderToSend` for a folder, `fileToSend` for one file, `fileToWrite` for a file it saves. They keep to the project, also behind a link, and to files that aren't hidden, because a web page or a log line can talk an agent into a path. Reading a picture for an AI call goes by its bytes instead (`lib/media.ts`). The project is `BLINK_PROJECT_DIR`, else what the client has open (MCP roots), else where the server was started; never the home folder or one above it.

## Files of the user's computer

`mcp/src/lib/media.ts` is the one way in and out. **`readMedia` goes by the bytes and takes pictures, recordings, videos and PDFs only**, so an agent that was talked into naming a key file sends nothing. `placeFor` runs before a call that costs money: it refuses an ending that isn't media or data, and a file that is there. A result that is a file never goes into the answer: a path, or a link.

## Adding a New Tool

1. Create or edit a file in `mcp/src/tools/`
2. Export tools as `{ name: { description, inputSchema (Zod), execute } }`. Every object in the input is a `z.strictObject`, nested ones too: a field the tool doesn't have is refused, never dropped
3. Import and spread into `allTools` in `mcp/src/tools/index.ts`
4. Add it to `mcp/README.md` and change the counts; `bun test` in `mcp/` says which
5. Bump the version in `mcp/package.json` and `mcp/src/index.ts`
6. Run `bun test`, then `npm run build` to verify
7. Commit + push → auto-publishes

## Marketplace Submission

- **Grok Build (formerly Cursor)**: Submit repo URL at [cursor.com/marketplace/publish](https://cursor.com/marketplace/publish)
- **Claude Code**: Submit at [claude.ai/settings/plugins/submit](https://claude.ai/settings/plugins/submit)
- **Codex**: Submit to official Codex plugin directory (coming soon)
