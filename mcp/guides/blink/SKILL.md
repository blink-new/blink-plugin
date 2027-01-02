---
name: blink
description: Start here for any Blink Cloud task (blink.new). How to connect with the CLI, the MCP server or the SDK, which key goes where, what to do when a call fails or needs a person, and which guide covers database, auth, storage, AI, backend, queue, deploy or domains. Use when a project uses @blinkdotnew/sdk, the blink CLI, a blnk_ key or core.blink.new.
metadata:
  short: "Connect, keys, errors, claims (start here)"
  commands: "init claim link unlink status open use login logout whoami project workspace account keys api-keys credits usage feedback support skills agent code"
---

# Blink Cloud

One backend for an app: SQL database, sign-in, file storage, AI gateway, realtime, queue, serverless backend, hosting and domains, under one project. Read this page, then the guide for your topic, then write code.

## Read a guide

Every topic at the end of this page has a guide. Three ways to the same text:

- CLI: `blink skills get database`
- MCP: the tool `blink_guide` with `topic: "database"`
- Neither: https://blink.new/.well-known/agent-skills/blink-database/SKILL.md, and what a guide calls `--ref <name>` is `references/<name>.md` in the same place

## Connect

- **CLI** (everything, deploys included): `npm install -g @blinkdotnew/cli`. Not installed? Write `npx @blinkdotnew/cli@latest` wherever a guide says `blink`.
- **MCP**: remote `https://blink.new/mcp`, or local `npx -y @blinkdotnew/mcp@latest`.
- **SDK** (your app's code): `npm install @blinkdotnew/sdk`, then `createClient({ projectId, publishableKey })` in a browser or `createClient({ projectId, secretKey })` on a server.

```bash
blink status                                    # which project and which sign-in this folder uses
npx @blinkdotnew/cli@latest login               # a link and a code for your person, from any machine; in CI set BLINK_API_KEY
blink workspace switch <id or name>             # a login belongs to one workspace; this goes to another one
blink init --name "Acme" --template web --yes   # new project, a starter app and .env (web, mobile or api)
blink link <project_id>                         # or: this folder belongs to a project you have
```

**Nobody signed in?** What the user asked for decides:

- **A backend, an API or a live site:** these need an account, so ask the user to sign in before you start. Run `npx @blinkdotnew/cli@latest login --json`: it ends with exit code 9, a link and a code. **Then end your turn with a message that holds both and one sentence why.** The user sees neither what a tool prints nor, with some agents, what you write before your next call. When they answer, run it again and go on. Can you run a command in the background that wakes you when it ends? Start the same command there with `--wait 10` instead of `--json` before that message, and you go on by yourself.
- **Only a database, sign-in or pictures, or no account wanted, or nobody signs in, or nobody can answer (a script, CI):** never stop for it. Start without an account:

```bash
npx @blinkdotnew/cli@latest init --template web --yes --json   # empty folder; in code you already have, without --template
```

It works at once: a project with a database, sign-in, pictures and a preview address, a starter app, `.env` and `claim.url`. When you are done, give the user `claim.url`: they claim the project within 72 hours, or Blink deletes it. `blink claim --json` prints it again. After the claim deploy once more, because the address from before is a draft and not the live site. Accounts made before the claim don't work after it. Raw HTTP: https://blink.new/auth.md.

Add `--json` to any command for output you can parse, and `--yes` where a script can't answer a question. What can't be undone stops without it (`CONFIRMATION_NEEDED`) and prints the command to run. Pass `--yes` only for what the user asked for.

## Keys

| Key | Where it goes | What it can do |
|---|---|---|
| `blnk_pk_...` publishable | browser and mobile code | what the project's security policy allows the signed-in user |
| `blnk_sk_...` project secret | server code only | full access to one project |
| `blnk_ak_...` workspace API key | CLI, MCP and `blink.new/api/v1` | manage every project in the workspace |
| `blnk_tk_...`, `blnk_rk_...` | kept by the CLI | one project that started without an account, before and after its claim |

`blink keys get publishable` prints the first, `blink keys get secret --reveal` the second. A secret key is shown once, and never to a workspace key made without the permission `admin`. Otherwise you get a token for 24 hours (`blnk_wt_`), which is not for a server that keeps running. `blink keys rotate secret` makes a new one to keep: ask the user first, because the old one ends 5 minutes later. Never put `blnk_sk_` or `blnk_ak_` in code that ships to a browser, in a commit or in a chat.

**A key for CI, a server or another agent:** make one for each, so one can end without the others.

```bash
blink api-keys create "CI" --expires 90d                        # prints the key once, alone on stdout
blink api-keys create "Chat app" --limit 20 --per month          # at most $20 of AI a month
blink api-keys list                                              # what each may do, what it spent, what stops it
blink api-keys log "CI"                                          # what it bought, changed or used, and what it was refused
blink api-keys pause "CI"                                        # resume, update and delete take a name or an id too
```

A new key does everyday work. It can't buy (`--allow buy`), manage keys, people and access (`--allow admin`) or use the connected Gmail, Slack and GitHub accounts (`--allow accounts`) unless the user wants that. Making and changing keys needs `admin` on the key you use: without it you get a link for the user. Somebody else has a key? `blink api-keys delete <key> --with-made --yes` ends it and every key made with it, and `blink api-keys log <id>` still says what it did.

## When something fails

1. Do what the error's `hint` says. It is written for you, and `fix.cli` is the command to run.
2. Not enough? Fetch the `docs` address in the error. All codes: https://cloud.blink.new/docs/errors.md
3. Retry only if the error says `retryable`. If it keeps failing, tell the user the `request_id`, or send it with `blink feedback "what happened" --request-id <id>`.
4. A fix that costs money, changes the plan or weakens security is the user's decision. Ask first.
5. Still stuck, or a question no guide answers? Ask Blink support, and read the answer a few minutes later:

```bash
blink support open --subject "Publish fails" --message "blink deploy answers 502 since 9:00. I tried it twice."
blink support get stk_a1b2c3d4            # "answered": true once there is one; "reply" writes again, "list" shows them all
blink support open --subject "Page is blank" --message "Since the last deploy." --file screenshot.png
blink support open --subject "Two charges" --message "Why were there two on December 3?" --account
blink support solve stk_a1b2c3d4          # shows the last answer and the command that closes the ticket
```

Any key gets general help. **Facts about the account, files, `list --all` and `solve` take the permission `admin`,** because whoever holds a key may not be the person it belongs to. Without it you get exit code 9 and one link: show it to the user, and run the command again when they have allowed it. Support changes nothing in the account for a key. For a refund, show the user `needs_person.url` from the ticket: they go on there, signed in. Where they have written in a ticket, a key only reads it (`SUPPORT_OPEN_A_NEW_TICKET`): open a new one with `--about <ticket_id>`. Never send a password or a key.

## When a step needs a person

A card number, a sign-in, a claim: some steps only a person can do. The answer then carries one link:

- **`needs_person: { url, why, expires_at }`**: show the user `url` and say `why`. That link opens exactly this step, so don't describe menus. The CLI then exits with code 9. Once the user is done, run the same command again, or run it with `--wait`, which waits for them and goes on by itself. End your turn with the link, as for signing in above: while a command waits, the user sees nothing. Don't look for a way around it.
- **Signing in** gives `needs_person.user_code` too: show the user the link and the code together. They type it on the page.
- **`CLAIM_REQUIRED`**: the same, with the link from `blink claim --json` (`claim.url`). `blink claim --wait` waits for it.
- **`PROJECT_CLAIMED`**: comes once after a claim and says who claimed it. Tell the user, and go on only if it was them or somebody they know. After a claim, AI, web data, email and tasks answer `CREDITS_OFF` until the owner turns them on in the project's settings, or with `blink project credits --on`.

## Credits and what they cost

`blink credits` says what is left, `blink usage --by project` where it went. When credits run out, tell the user. With their yes to the price:

```bash
blink credits buy 100                          # shows how many credits that is and stops
blink credits buy 100 --yes --max-price 100    # buys them with the card on file
blink credits reload                           # whether they fill up by themselves; `on` or `off` changes that
```

Never pick the amount yourself, and don't buy again while a payment is still being confirmed: look at `blink credits` first. The same amount asked for again within ten minutes, or after a person has paid on the page, charges nothing: the command says what is there. So when an answer got lost, just run it again. When the user wants the same amount once more, the command for it is in that answer, as `buy_once_more` with `--json`. It names the purchase it follows (`--again pur_…`), so it can be run again as safely.

## Take a project along

`blink project export` saves a whole project into one folder: the database, every stored file, the people who sign in, the settings, the website that is live, the backend's source and, for a project made in the app builder, its code. `export.json` in it says what is there and what is not. If it stops, run the same command again. No key and no value of a variable is in it; `blink env pull` gets those. The database holds people's data and password hashes, so don't commit the folder.

## Topics

<!-- BEGIN TOPICS: written by scripts/sync-guides.ts from each guide's description -->
- **ai**: AI gateway for any code. One address (https://core.blink.new/api/v1/ai) and one key for text, image, video, speech, transcription and embedding models, with the OpenAI, Anthropic and AI SDKs. Fallback models, presets, prices per call. Also AI phone calls, the blink CLI and MCP tools, and blink.ai inside Blink apps.
- **auth**: Authentication with managed and headless modes. Social providers, email/password, email verification and sign-up settings, magic links, RBAC, and the security policy that decides which modules (db, ai, storage, realtime, rag) need a signed-in user. (`--ref`: expo)
- **backend**: Blink Backend — a server of your own in TypeScript (Hono) for webhooks, server-side secrets, custom APIs. Environment variables and server secrets. Needs the Business plan (from $40 a month), Pro or Max. (`--ref`: alerts)
- **billing**: The Blink plan of a workspace and its bill. See, buy and raise the plan, pay it by the year, end it or keep it, list and pay invoices, see what was paid, set the billing email, address and tax ID, and put a card on file. Use when a call says a bigger plan is needed, when a payment failed, or when the user asks about cost, invoices, receipts or cards.
- **builder**: The Blink app builder from a terminal. Send its agent a prompt, wait for the build, answer its questions, read or download the source it saved, and go back to a saved version. For apps made on blink.new, not for code you write yourself.
- **connectors**: OAuth connector system for 38+ third-party services. Execute API calls to Google, Notion, Slack, Discord, GitHub, Stripe, Jira, HubSpot, Salesforce, LinkedIn, and more. (`--ref`: google-ads)
- **database**: Database CRUD with automatic camelCase conversion. Create, list, update, delete, upsert, count, exists. Raw SQL via CLI. Boolean handling for SQLite. (`--ref`: data-spaces)
- **deploy**: Build and deploy Blink apps to production. Preview vs production deploys, past deploys and going back to one, static site hosting.
- **domains**: Custom domain management. Add a domain bought elsewhere, connect one bought on Blink, buy, renew or move one with the card on file, DNS records, SSL verification, and domain search.
- **full-stack**: End-to-end guide for building and shipping a Blink app. Project setup, SDK init, auth, database, backend, deploy, and custom domains. The order of the steps, and the guide for each.
- **github**: GitHub through the Blink GitHub App. Clone repos, push code, open pull requests, create issues, check CI and call the GitHub REST API, with no personal access token.
- **notifications**: Send emails (HTML/text, attachments, cc/bcc), SMS messages, and manage phone numbers for AI calling. Platform-provided — no API keys needed.
- **people**: The people of an app, a project and a workspace. Find, add, block, sign out, delete and export an app's users; invite people to a workspace or to one project, change their role, remove them, and use the invite link.
- **queue**: Background task queue and cron schedules. Enqueue tasks, named FIFO queues with parallelism, auto-retry. Needs a Blink backend, so the Business plan (from $40 a month), Pro or Max.
- **rag**: Knowledge base with vector search, document upload, collections, and AI-powered Q&A with citations. Semantic search over uploaded documents.
- **realtime**: WebSocket pub/sub messaging with channels, presence tracking, and message history. Real-time communication for chat, collaboration, and live updates.
- **storage**: File storage for an app. Upload with progress, public and private files, links, download, move, rename and delete, from the SDK and from the CLI.
<!-- END TOPICS -->
