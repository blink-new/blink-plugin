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

- **Ask your agent to sign in to Blink.** `blink_login` gives it a link and a code to show you; you open the link in any browser. It works from a server or a cloud agent too, at once and without a restart, and `BLINK_API_KEY` stays out of the config.
- **Log in with the CLI**: `npx @blinkdotnew/cli@latest login`. The server and the CLI share one login, in `~/.config/blink/config.toml`.
- **Set a key**: create one on the [API keys](https://developers.blink.new/api-keys) page (it starts with `blnk_ak_`) and put it in `BLINK_API_KEY`. A key set there wins over a saved login.

## Tools (111)

### Guides
- `blink_guide` — How to use Blink Cloud, topic by topic: the same guides as `blink skills get` in the CLI. Your agent reads it first

### Your account
- `blink_login` — Sign in from any computer: a link and a code for you, and it goes on when you are done
- `blink_logout` — Sign out and end the login's key everywhere
- `blink_whoami` — Person, workspace, plan, role, and what the key may do
- `blink_account_get` — Your profile and preferences
- `blink_account_update` — Change them
- `blink_account_delete` — The page where you delete your account; the tool deletes nothing
- `blink_connected_apps` — Apps such as Claude that you let into this workspace
- `blink_connected_app_disconnect` — End what one of them may do
- `blink_ai_app_allow` — The page where you let an app run AI at your cost
- `blink_needs_person_status` — Whether you have finished a step another tool asked you to do on a page

### API keys
- `blink_api_key_list` — What each key may do, its limits, what it spent, and what stops it
- `blink_api_key_create` — Make a key, with limits; it is saved in a private file, never shown
- `blink_api_key_update` — Rename, limit, pause or resume a key
- `blink_api_key_delete` — End a key, and the ones it made if you say so
- `blink_api_key_permission` — A link for you to let a key buy or manage access, or take that away
- `blink_api_key_allow_network` — A link for the owner to let a key work on a new network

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

### Deploys
- `blink_deploy` — Send a built folder of your project to a preview or the live address
- `blink_deployments` — List past deployments, or read one with its whole error
- `blink_rollback` — Put an earlier production deployment live again, without a build
- `blink_promote` — Make the newest preview live, without a build

`blink_deploy` sends files only from inside your project: the folder your editor has open, else the folder the server was started in. If your client starts it somewhere else, set `BLINK_PROJECT_DIR` to the project's folder in `env`. It never uploads `.env` files, other dotfiles, `.git` or `node_modules`.

### Hosting
- `blink_hosting_status` — Check hosting state and address
- `blink_hosting_activate` — Publish the Blink builder's version (Starter plan or higher). Not for sites sent with `blink_deploy` or `blink deploy --prod`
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
- `blink_phone_buy` — Buy a number (from 25 credits a month, paid plan)
- `blink_phone_release` — Release a number

### AI gateway
- `blink_ai_text` — Text from a prompt
- `blink_ai_image` — Make an image
- `blink_ai_video` — Make a video
- `blink_ai_speech` — Text to speech
- `blink_ai_transcribe` — Speech to text
- `blink_ai_call` — Make an AI phone call
- `blink_ai_image_edit` — Edit an image
- `blink_ai_animate` — Turn an image into a video
- `blink_ai_call_status` — Check a call

### Web
- `blink_web_search` — Search the web
- `blink_web_fetch` — Fetch a page as text

### Connectors
- `blink_connector_exec` — Call a connected service
- `blink_connector_linked` — List connected accounts
- `blink_connector_status` — Check one provider

### Versions (only for apps made in the Blink app builder)
- `blink_versions_list` — List versions saved in the app builder (not site deployments)
- `blink_versions_save` — Save a version
- `blink_versions_restore` — Put the builder's files back to a version

### Workspace, credits and security
- `blink_workspace_list` — The workspace in use, and those this computer has a login to
- `blink_credits` — Credits left, and what you used this month
- `blink_security_get` — Get the security policy
- `blink_security_set` — Say whether a module needs sign-in
- `blink_cors_set` — Set allowed websites
- `blink_workspace_create` — Create a workspace, with a saved login to it
- `blink_workspace_switch` — Work in another workspace from now on
- `blink_workspace_members` — List members
- `blink_workspace_invite` — Invite a person
- `blink_cors_get` — Get allowed websites
- `blink_usage` — Your use by hour, day, week or month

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
