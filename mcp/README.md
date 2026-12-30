# Blink MCP Server

**The agentic cloud.** Your agent writes the app. [Blink Cloud](https://developers.blink.new) runs it.

This server gives your AI coding agent direct access to production-grade cloud infrastructure — SQL databases, user authentication, file storage, serverless backends, task queues, custom domains, and hosting — without requiring you to configure infrastructure or deal with DevOps.

[Website](https://developers.blink.new) · [Documentation](https://blink.new/docs/cloud) · [CLI](https://www.npmjs.com/package/@blinkdotnew/cli) · [SDK](https://www.npmjs.com/package/@blinkdotnew/sdk)

## Why Blink

| | AWS / GCP | Vercel | Supabase | **Blink** |
|---|---|---|---|---|
| Database | RDS/Spanner setup | ❌ | ✅ Postgres | ✅ SQLite |
| Auth | Cognito/IAM config | ❌ | ✅ | ✅ Zero-config |
| Storage | S3 + IAM policies | ❌ | ✅ | ✅ |
| Backend | Lambda/Cloud Functions | Serverless only | Edge Functions | ✅ Hono |
| Task Queue | SQS/Cloud Tasks | ❌ | ❌ | ✅ Built-in |
| Hosting | CloudFront + S3 | ✅ Frontend only | ❌ | ✅ Full-stack |
| Domains | Route53 config | ✅ | ❌ | ✅ Purchase + connect |
| Setup time | Hours/days | Minutes | Minutes | **One command** |
| DevOps needed | Yes | Some | Some | **None** |

Blink is the serverless cloud that ships with everything. No infrastructure to configure, no services to stitch together, no DevOps to hire.

## Install

No install step needed — the configs below use `npx` to fetch the latest version on demand.

> **Don't `npm install -g @blinkdotnew/mcp`.** A globally-installed copy shadows the registry: `npx` will keep running the stale global instead of pulling new versions, and you'll be stuck on whatever version you first installed. Always use the `npx -y @blinkdotnew/mcp@latest` form below.

## Your agent reads the guides by itself

The server tells your agent to call `blink_guide` before it starts, so you don't have to install skills. Clients that read MCP resources find the same guides at `skill://blink/SKILL.md`, and clients with the [MCP skills extension](https://modelcontextprotocol.io/seps/2640-skills-extension) list them as skills.

## Start without an account

Leave out `BLINK_API_KEY` and ask your agent to build something. `blink_project_start` starts a project at once: database, sign-in, pictures and a preview address. It returns a link; open it within 72 hours and claim the project, or Blink deletes it. `blink_project_claim` gives the link again; within an hour after the claim it says who claimed the project and picks up the new key, which ends after 30 days. How it works: https://blink.new/auth.md

## Use with Cursor

Add to your Cursor settings or project `mcp.json`:

```json
{
  "mcpServers": {
    "blink": {
      "command": "npx",
      "args": ["-y", "@blinkdotnew/mcp@latest"],
      "env": { "BLINK_API_KEY": "your-api-key" }
    }
  }
}
```

## Use with Claude Code

Add to your `.mcp.json`:

```json
{
  "mcpServers": {
    "blink": {
      "command": "npx",
      "args": ["-y", "@blinkdotnew/mcp@latest"],
      "env": { "BLINK_API_KEY": "your-api-key" }
    }
  }
}
```

## Use with Codex

Same config in `.mcp.json` at your project root.

## Sign in

Sign up at [developers.blink.new](https://developers.blink.new), then do one of these:

- **Log in with the CLI**: `npx @blinkdotnew/cli@latest login`. The server reads the login the CLI saves in `~/.config/blink/config.toml`, so you can leave `BLINK_API_KEY` out of the config. It works at once, without a restart.
- **Set a key**: create one on the [API keys](https://developers.blink.new/api-keys) page (it starts with `blnk_ak_`) and put it in `BLINK_API_KEY`. A key set there wins over a saved login.

## Tools (122)

### Guides
- `blink_guide` — How to use Blink Cloud, topic by topic: the same guides as `blink skills get` in the CLI. Your agent reads it first

### Your account
- `blink_needs_person_status` — Whether you have finished a step another tool asked you to do on a page

### Projects
- `blink_project_start` — Start a project without a Blink account; returns a claim link
- `blink_project_claim` — The claim link again, or the switch to the new key after the claim
- `blink_project_list` — List all projects
- `blink_project_create` — Create a project, with its own data or in a data space
- `blink_project_get` — Get one project
- `blink_project_update` — Change name or visibility
- `blink_project_delete` — Delete a project
- `blink_project_keys` — Get the publishable key for the SDK

### Database (SQLite)
- `blink_db_query` — Run SQL, on the live or the staging database (up to 1 MB a call)
- `blink_db_schema` — List the tables and how they were created

### Data spaces
A data space holds a database, users, files and a backend. Apps in one workspace can share one.

- `blink_data_space_list` — List data spaces and the apps that use each
- `blink_data_space_create` — Create an empty one, before there is any app
- `blink_data_space_connect` — Connect an app to one
- `blink_data_space_disconnect` — Give an app back its own data
- `blink_data_space_rename` — Rename one
- `blink_data_space_delete` — Delete one that no app uses

### Environment variables
- `blink_env_list` — List variables
- `blink_env_set` — Set a variable
- `blink_env_delete` — Delete a variable

### Auth configuration
- `blink_auth_get_config` — Get sign-in settings
- `blink_auth_set_config` — Change mode, turn providers on or off

### Backend
- `blink_backend_deploy` — Deploy a Hono server. Needs the Business plan (from $40 a month), Pro or Max
- `blink_backend_status` — Check the deployment
- `blink_backend_logs` — Read request logs

### Hosting
- `blink_hosting_status` — Check hosting state and address
- `blink_hosting_activate` — Publish the Blink builder's version (Starter plan or higher). Not for sites sent with `blink deploy --prod`
- `blink_hosting_deactivate` — Take the site offline
- `blink_hosting_reactivate` — Turn hosting on again

### Domains
- `blink_domains_list` — List a project's domains
- `blink_domains_add` — Add a domain bought elsewhere (Starter plan or higher)
- `blink_domains_verify` — Check its DNS again
- `blink_domains_search` — Search domains to buy
- `blink_domains_remove` — Remove a domain
- `blink_domains_purchase` — Get the page where a person buys the domain
- `blink_domains_connect` — Connect a domain bought on Blink, by name
- `blink_domains_my` — List the domains bought on Blink

### Queue and cron
- `blink_queue_enqueue` — Send a task. Needs the Business plan (from $40 a month), Pro or Max
- `blink_queue_schedule` — Create or change a cron schedule
- `blink_queue_list` — List tasks
- `blink_queue_stats` — Counts by status
- `blink_queue_cancel` — Cancel a waiting task
- `blink_queue_schedules` — List schedules
- `blink_queue_dlq` — List dead tasks
- `blink_queue_get` — Get one task
- `blink_queue_create_queue` — Create a named queue
- `blink_queue_list_queues` — List named queues
- `blink_queue_delete_queue` — Delete a named queue
- `blink_queue_schedule_pause` — Pause a schedule
- `blink_queue_schedule_resume` — Resume a schedule
- `blink_queue_schedule_delete` — Delete a schedule
- `blink_queue_dlq_retry` — Send a dead task again

### Storage
- `blink_storage_list` — List files
- `blink_storage_url` — Get a link to a file: permanent for a public one, 15 minutes for a private one
- `blink_storage_delete` — Delete a file

### Realtime
- `blink_realtime_publish` — Publish an event to a channel

### Knowledge base (RAG)
- `blink_rag_search` — Search, or ask with an AI answer
- `blink_rag_collections` — List collections

### Email and SMS
- `blink_notify_email` — Send an email
- `blink_sms_send` — Send a text message

### Phone numbers
- `blink_phone_list` — List numbers
- `blink_phone_search` — Numbers that can be bought, with their price
- `blink_phone_buy` — Buy a number: one you choose, or the first there is (from 25 credits a month, paid plan)
- `blink_phone_label` — Name a number
- `blink_phone_release` — Release a number

### AI gateway
- `blink_ai_models` — Find a model by kind, price and abilities, or read everything about one
- `blink_ai_text` — Ask any text model: files, a conversation, tools, or JSON by your schema
- `blink_ai_image` — Make images, saved to a file or as a link
- `blink_ai_image_edit` — Change images: links or files on your computer
- `blink_ai_video` — Make a video from a prompt, pictures or another video
- `blink_ai_animate` — Turn an image into a video
- `blink_ai_video_status` — How far a video is, or the videos of the last days
- `blink_ai_speech` — Text to speech, music and sound effects
- `blink_ai_transcribe` — Speech to text or subtitles, from a link or a file
- `blink_ai_embed` — Turn texts into vectors
- `blink_ai_rerank` — Sort documents by how well they answer a question
- `blink_ai_decide` — Yes-or-no and pick-one questions, answered with a probability
- `blink_ai_extract` — Named values out of a text, picture or PDF
- `blink_ai_realtime_secret` — A secret for one live voice session in a browser
- `blink_ai_request` — Any other request to the gateway
- `blink_ai_history` — Model calls that were made, or everything about one
- `blink_ai_sessions` — Calls grouped by session
- `blink_ai_spend` — What calls cost by model, key, project, person, tag or day
- `blink_ai_charts` — Saved charts: list, save, share, delete
- `blink_ai_batch_create` — Up to 1,000 requests at the lower batch price
- `blink_ai_batches` — How far batches are
- `blink_ai_batch_results` — The answers of a batch
- `blink_ai_batch_cancel` — Stop a batch
- `blink_ai_batch_delete` — Delete a batch that has ended
- `blink_ai_presets` — Presets, or one with its versions
- `blink_ai_preset_save` — Make or change a preset
- `blink_ai_preset_restore` — Bring one back, or an older version
- `blink_ai_preset_delete` — Delete one
- `blink_ai_balance` — Dollars and credits left for AI, and this key's limit
- `blink_ai_rules` — What every AI call is held to: models, providers, budget
- `blink_ai_rules_set` — Change those rules
- `blink_ai_labels` — Questions a model answers about your calls
- `blink_ai_exports` — Send calls to Langfuse, Datadog, PostHog, a webhook and others
- `blink_ai_apps` — Apps that run AI at your cost: spending, limit, end
- `blink_ai_call` — Make an AI phone call
- `blink_ai_call_status` — Check a phone call

Files are read from your computer only when they are pictures, recordings, videos or PDFs, and nothing is overwritten unless you say so.

### Web
- `blink_web_search` — Search the web
- `blink_web_fetch` — Fetch a page as text
- `blink_web_scrape` — Read a page as plain text, or get fields out of it

### Connectors
- `blink_connector_exec` — Call a connected service
- `blink_connector_linked` — List connected accounts
- `blink_connector_status` — Check one provider

### Versions (only for apps made in the Blink app builder)
- `blink_versions_list` — List versions saved in the app builder (not site deployments)
- `blink_versions_save` — Save a version
- `blink_versions_restore` — Put the builder's files back to a version

### Workspace, credits and security
- `blink_workspace_list` — List workspaces
- `blink_credits` — Credits left, and what you used this month
- `blink_security_get` — Get the security policy
- `blink_security_set` — Say whether a module needs sign-in
- `blink_cors_set` — Set allowed websites
- `blink_workspace_create` — Create a workspace
- `blink_workspace_switch` — Switch workspace
- `blink_workspace_members` — List members
- `blink_workspace_invite` — Invite a person
- `blink_cors_get` — Get allowed websites
- `blink_usage` — Your use by hour, day, week or month

A site you build yourself goes live from the terminal, not from a tool: `blink deploy ./dist --prod`.

## Supported Stacks

Blink works with any frontend framework that outputs static files:

- **React** (Vite, Create React App)
- **Next.js** (static export)
- **Vue** / **Nuxt**
- **Svelte** / **SvelteKit**
- **Astro**
- **Expo React Native** (with Blink backend)
- **Plain HTML/CSS/JS**

Backend is TypeScript/JavaScript only (Hono).

## Links

- [Blink Cloud](https://developers.blink.new) — Sign up and open the console
- [Documentation](https://blink.new/docs/cloud)
- [CLI](https://www.npmjs.com/package/@blinkdotnew/cli) — Terminal companion
- [SDK](https://www.npmjs.com/package/@blinkdotnew/sdk) — Client-side SDK

## License

MIT
