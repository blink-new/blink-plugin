---
name: blink
description: Start here for any Blink Cloud task (blink.new). Says how to connect (CLI, SDK, MCP), which Blink skill covers database, auth, storage, AI, backend, queue, deploy or domains, and how to recover from a Blink error. Use when a project uses @blinkdotnew/sdk, the blink CLI, a blnk_ key, or core.blink.new.
---

# Blink

Blink Cloud is one backend for an app: SQL database, auth, file storage, AI gateway, realtime, queue, serverless backend, hosting and custom domains, all under one project and one key. This skill only routes you; load the specific skill before writing code.

## Connect

- **No account, or nobody there to sign in:** `npx @blinkdotnew/cli@latest init --template web --yes --json` in an empty folder. It works at once: a project with a database, sign-in, pictures and a preview address, a starter app, `.env` and `claim.url`. Give the user `claim.url` when you are done: they must claim the project within 72 hours or Blink deletes it. `npx @blinkdotnew/cli@latest claim --json` prints it again. In code you already have, leave out `--template`. Raw HTTP and every detail: https://blink.new/auth.md.
- **CLI** (deploys, SQL, secrets, domains): `npm install -g @blinkdotnew/cli`, then `blink login`. Add `--json` for machine-readable output.
- **SDK** (app code): `npm install @blinkdotnew/sdk`, then `createClient({ projectId, publishableKey })` in the browser or `createClient({ projectId, secretKey })` on a server.
- **MCP**: remote `https://blink.new/mcp` (OAuth), or local `npx -y @blinkdotnew/mcp@latest`. Discovery: https://blink.new/.well-known/mcp.json.
- **Skills**: `npx skills add blink-new/blink-plugin` installs the Blink skills locally.

## Keys

| Key | Where it goes | What it can do |
|---|---|---|
| `blnk_pk_...` publishable | browser and mobile code | what the project's security policy allows the signed-in user |
| `blnk_sk_...` project secret | server code only | full access to one project |
| `blnk_ak_...` workspace API key | CLI and `blink.new/api/v1` | manage every project in the workspace |
| `blnk_tk_...` | kept by the CLI | one project nobody has claimed yet, for 72 hours |
| `blnk_rk_...` | kept by the CLI | one claimed project, and nothing else in the workspace |

Never put `blnk_sk_` or `blnk_ak_` in code that ships to a browser.

## When something fails

1. Read the error's `code` and `hint` and do what the hint says. The hint is written for you.
2. If it isn't enough, fetch the `docs` URL in the error (markdown).
3. Retry only if the error says it's retryable. Report `request_id` if it keeps failing.
4. If the fix needs money, a plan change or weaker security, tell the user instead of doing it.
5. `CLAIM_REQUIRED`: run `npx @blinkdotnew/cli@latest claim --json` and give the user `claim.url`. The next command within an hour after the claim picks up the new key and stops once with `PROJECT_CLAIMED` and who claimed it (`k…@gmail.com`): tell the user, and go on only if it was them or somebody they know. That key ends after 30 days. After a claim AI, web data, email and tasks answer `CREDITS_OFF` until the owner turns them on in the project's settings: tell them.

All codes, one page: https://blink.new/docs/errors.md. Docs index for agents: https://blink.new/docs/llms.txt.

## Which skill

<!-- BEGIN GENERATED: skill-index (bun scripts/agent-docs/sync-skill-docs.ts; do not edit by hand) -->
- **blink-ai**: AI gateway for any code. One address (https://core.blink.new/api/v1/ai) and one key for text, image, video, speech, transcription and embedding models, with the OpenAI, Anthropic and AI SDKs. Fallback models, presets, prices per call. Also AI phone calls, the blink CLI and MCP tools, and blink.ai inside Blink apps. (https://blink.new/.well-known/agent-skills/blink-ai/SKILL.md)
- **blink-auth**: Authentication with managed and headless modes. Social providers, email/password, email verification and sign-up settings, magic links, RBAC, and the security policy that decides which modules (db, ai, storage, realtime, rag) need a signed-in user. (https://blink.new/.well-known/agent-skills/blink-auth/SKILL.md)
- **blink-backend**: Blink Backend — Hono server on CF Workers for webhooks, server-side secrets, custom APIs. Pro+ only. Deploy via CLI. (https://blink.new/.well-known/agent-skills/blink-backend/SKILL.md)
- **blink-connectors**: OAuth connector system for 38+ third-party services. Execute API calls to Google, Notion, Slack, Discord, GitHub, Stripe, Jira, HubSpot, Salesforce, LinkedIn, and more. (https://blink.new/.well-known/agent-skills/blink-connectors/SKILL.md)
- **blink-database**: Database CRUD with automatic camelCase conversion. Create, list, update, delete, upsert, count, exists. Raw SQL via CLI. Boolean handling for SQLite. (https://blink.new/.well-known/agent-skills/blink-database/SKILL.md)
- **blink-deploy**: Build and deploy Blink apps to production. Preview vs production deploys, past deploys and going back to one, static site hosting. (https://blink.new/.well-known/agent-skills/blink-deploy/SKILL.md)
- **blink-domains**: Custom domain management. Add a domain bought elsewhere, connect one bought on Blink, DNS setup, SSL verification, domain search, and where a person buys a domain. (https://blink.new/.well-known/agent-skills/blink-domains/SKILL.md)
- **blink-full-stack**: End-to-end guide for building and shipping a Blink app. Project setup, SDK init, auth, database, backend, deploy, and custom domains. Index to all other skills. (https://blink.new/.well-known/agent-skills/blink-full-stack/SKILL.md)
- **blink-github**: GitHub operations via the Blink GitHub App — clone repos, push code, open pull requests, create issues, check CI, and call the GitHub REST API. No PAT needed. Connect once at blink.new/settings?tab=connectors and every surface (CLI and MCP) works automatically. (https://blink.new/.well-known/agent-skills/blink-github/SKILL.md)
- **blink-notifications**: Send emails (HTML/text, attachments, cc/bcc), SMS messages, and manage phone numbers for AI calling. Platform-provided — no API keys needed. (https://blink.new/.well-known/agent-skills/blink-notifications/SKILL.md)
- **blink-queue**: Background task queue and cron schedules. Enqueue tasks, named FIFO queues with parallelism, auto-retry. Requires Blink Backend (Pro+). (https://blink.new/.well-known/agent-skills/blink-queue/SKILL.md)
- **blink-rag**: Knowledge base with vector search, document upload, collections, and AI-powered Q&A with citations. Semantic search over uploaded documents. (https://blink.new/.well-known/agent-skills/blink-rag/SKILL.md)
- **blink-realtime**: WebSocket pub/sub messaging with channels, presence tracking, and message history. Real-time communication for chat, collaboration, and live updates. (https://blink.new/.well-known/agent-skills/blink-realtime/SKILL.md)
- **blink-storage**: File upload with progress tracking and public URLs. Download, remove files. CLI for management. Extension auto-detection. (https://blink.new/.well-known/agent-skills/blink-storage/SKILL.md)
<!-- END GENERATED: skill-index -->

<!-- BEGIN GENERATED: troubleshooting (bun scripts/agent-docs/sync-skill-docs.ts; do not edit by hand) -->
## Troubleshooting

Blink Cloud error bodies carry `code`, `hint`, `docs`, `retryable` and `request_id` beside the `error` text. Do what `hint` says first; fetch `docs` (markdown) for the full fix. Every code: https://blink.new/docs/errors.md

- **`PROJECT_SERVER_KEY_REQUIRED`** (HTTP 403, don't retry as is): Call it from your server or Blink backend with the project's secret key (createClient({ projectId, secretKey })). A signed-in app user, a publishable key or no credential is refused. Retrying with the same credential will not help. [Details](https://core.blink.new/errors/PROJECT_SERVER_KEY_REQUIRED.md)
- **`CONNECTOR_SERVER_KEY_REQUIRED`** (HTTP 403, don't retry as is): Move this blink.connectors call to your Blink backend: createClient({ projectId, secretKey: env.BLINK_SECRET_KEY }). Browser code calls your backend route instead. App users, publishable keys and no credential are refused; retrying will not help. [Details](https://core.blink.new/errors/CONNECTOR_SERVER_KEY_REQUIRED.md)
- **`RECIPIENT_NOT_ALLOWED`** (HTTP 403, don't retry as is): Send email to anyone else from your server: createClient({ projectId, secretKey: process.env.BLINK_SECRET_KEY }), then blink.notifications.email(...). An app user, a publishable key or a signed-out visitor can email only the project owner. Retrying will not help. [Details](https://core.blink.new/errors/RECIPIENT_NOT_ALLOWED.md)
- **`CONNECTOR_DISABLED`** (HTTP 403, don't retry as is): Enable this connector in Project > Dashboard > Connectors (under Configuration), or on the project's Connectors page at https://developers.blink.new, then retry. Connecting an account in Workspace Settings does not enable it per project. Retrying before the user toggles it on will fail again. [Details](https://core.blink.new/errors/CONNECTOR_DISABLED.md)
- **`AGENT_WEBHOOK_URL_FORBIDDEN`** (HTTP 403, don't retry as is): An app user's agent call may only use webhook_tools on https://<last 8 of project id>.backend.blink.new. To call another URL, run the agent from your server with the project's secret key (blnk_sk_...). Retrying unchanged will not help. [Details](https://core.blink.new/errors/AGENT_WEBHOOK_URL_FORBIDDEN.md)
- **`DATABASE_NOT_READY`** (HTTP 503, retry may help): The call is right. Wait `details.retry_after_sec` seconds (also in the `Retry-After` header), then send the same call again. Do not change it. [Details](https://core.blink.new/errors/DATABASE_NOT_READY.md)
- **`DATABASE_NOT_FOUND`** (HTTP 404, don't retry as is): This project has no database yet, and this call does not make one. Run `blink db query "SELECT 1"` or create it on the project's Database page, then send the call again. Check the project ID too: an app that uses another app's data is called by that app's ID. [Details](https://core.blink.new/errors/DATABASE_NOT_FOUND.md)
- **`DATABASE_PAUSED`** (HTTP 503, retry may help): Send the same call again after two seconds. Reads work all the time. It normally takes about a second and never more than two minutes. [Details](https://core.blink.new/errors/DATABASE_PAUSED.md)
- **`INVALID_PROJECT_ID_FORMAT`** (HTTP 400, don't retry as is): The project id in the URL has characters a project id never has. Use the exact id of the project, from https://developers.blink.new or `blink status --json`; retrying the same URL will not help. [Details](https://core.blink.new/errors/INVALID_PROJECT_ID_FORMAT.md)
- **`ACCESS_DENIED`** (HTTP 403, don't retry as is): Blink refused this request. Retrying will not help. Tell the user and stop; they can quote the request_id to Blink support. [Details](https://core.blink.new/errors/ACCESS_DENIED.md)
- **`PROJECT_NOT_FOUND`** (HTTP 404, don't retry as is): No Blink project has this id, or it was deleted. Check the id (https://developers.blink.new lists your projects, or run `blink status --json` in the project folder) and use it exactly; retrying the same id will not help. [Details](https://core.blink.new/errors/PROJECT_NOT_FOUND.md)
- **`CREDIT_CHECK_UNAVAILABLE`** (HTTP 402, retry may help): Blink could not check this workspace's credits right now; the credits themselves may be fine. Retry in a few seconds. If it keeps failing, report the request_id. [Details](https://core.blink.new/errors/CREDIT_CHECK_UNAVAILABLE.md)
- **`AI_CREDITS_ON_HOLD`** (HTTP 429, retry may help): Each AI call holds its price while it runs, and the calls running now hold what is left. Retry in a few seconds, or run fewer calls at once. The credits themselves are not used up. [Details](https://core.blink.new/errors/AI_CREDITS_ON_HOLD.md)
- **`INSUFFICIENT_CREDITS`** (HTTP 402, don't retry as is): The project owner's workspace has no Blink credits left. Retrying will not help. Tell the user to upgrade at https://blink.new/pricing or turn on auto-reload, then stop. [Details](https://core.blink.new/errors/INSUFFICIENT_CREDITS.md)
- **`STORAGE_TOTAL_REACHED`** (HTTP 402, don't retry as is): The project owner's workspace stores all the files its plan includes, so this one was not saved. Retrying will not help. Tell the user to upgrade at https://blink.new/pricing or to delete files they no longer need, then stop. Never delete files on your own to make room. [Details](https://core.blink.new/errors/STORAGE_TOTAL_REACHED.md)
- **`SANDBOX_OUTPUT_TOO_LARGE`** (HTTP 413, don't retry as is): A command that gets this was started: do not run it again, check what it did in the sandbox. Read a large file in parts there (`head -c 100000 FILE`, `sed -n "1,500p" FILE`), and send large output to a file (`CMD > /tmp/out.txt 2>&1`). The same request fails again. [Details](https://core.blink.new/errors/SANDBOX_OUTPUT_TOO_LARGE.md)
- **`AI_FREE_SERVER_KEY`** (HTTP 402, don't retry as is): The project owner's workspace is on the free plan, where Blink AI runs only from the app's own client (blink.ai in the browser, signed in or with the publishable key), not with the project secret key. Call it from the app's frontend, or tell the user to upgrade at https://blink.new/pricing. [Details](https://core.blink.new/errors/AI_FREE_SERVER_KEY.md)
- **`AI_FREE_INPUT_LIMIT`** (HTTP 402, don't retry as is): On the free plan one text, object, agent or RAG search request can send about 400 KB of input (roughly 100,000 tokens). Retrying the same request will not help. Send less (trim history, summarize, split the input), or tell the user to upgrade at https://blink.new/pricing. [Details](https://core.blink.new/errors/AI_FREE_INPUT_LIMIT.md)
- **`MODEL_TIER_RESTRICTED`** (HTTP 403, don't retry as is): The requested model needs a higher plan than this workspace has. Retry without `model` (the default model) or with a model the plan includes, or ask the user to upgrade at https://blink.new/pricing. [Details](https://core.blink.new/errors/MODEL_TIER_RESTRICTED.md)
- **`QUEUE_TIER_RESTRICTED`** (HTTP 403, don't retry as is): Blink Queue needs the Business plan (from $40 a month), Pro or Max, and this workspace has none of them. Retrying will not help. Tell the user to upgrade at https://blink.new/pricing, or do the work without a queue. [Details](https://core.blink.new/errors/QUEUE_TIER_RESTRICTED.md)
- **`QUEUE_CRON_INVALID`** (HTTP 400, don't retry as is): Send five fields: minute hour day-of-month month day-of-week, for example "0 9 * * 1-5" (weekdays at 9:00). `options.timezone` is an IANA name such as "America/New_York". Nothing was saved. Fix the text the error names, then send it again. [Details](https://core.blink.new/errors/QUEUE_CRON_INVALID.md)
- **`AI_IMAGE_BLOCKED_BY_SAFETY`** (HTTP 422, don't retry as is): The model's safety filter blocked the generated image; no credits were charged. Change the photo or the prompt (ask for a clearly non-sexual, realistic result); resending the same request is not a fix. Blink cannot turn the filter off. [Details](https://core.blink.new/errors/AI_IMAGE_BLOCKED_BY_SAFETY.md)
- **`AI_IMAGE_NOT_GENERATED`** (HTTP 422, don't retry as is): The model returned no image (a text answer, or none); no credits were charged. Ask for the image explicitly (for example 'Generate an edited image of ...'); if its reply declines or the same prompt fails again, change what is asked for. [Details](https://core.blink.new/errors/AI_IMAGE_NOT_GENERATED.md)
- **`INVALID_JSON`** (HTTP 400, don't retry as is): Send a JSON object body with `Content-Type: application/json`. Check quoting: in a shell, put the JSON in single quotes or a file (`-d @body.json`). [Details](https://core.blink.new/errors/INVALID_JSON.md)
- **`PAYLOAD_TOO_LARGE`** (HTTP 413, don't retry as is): Nothing ran. Split the work into smaller requests, or upload large files with blink.storage instead of sending them inline; the same body will fail again. [Details](https://core.blink.new/errors/PAYLOAD_TOO_LARGE.md)
- **`INTERNAL`** (HTTP 500, retry may help): Blink hit an internal error. Retry once. If it fails again, stop and report the request_id to the user. [Details](https://core.blink.new/errors/INTERNAL.md)
<!-- END GENERATED: troubleshooting -->
