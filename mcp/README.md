# Blink MCP Server

**The agentic cloud.** Your agent writes the app. [Blink Cloud](https://cloud.blink.new) runs it.

This server gives your AI coding agent direct access to production-grade cloud infrastructure — SQL databases, user authentication, file storage, serverless backends, task queues, custom domains, and hosting — without requiring you to configure infrastructure or deal with DevOps.

[Website](https://cloud.blink.new) · [Documentation](https://cloud.blink.new/docs) · [CLI](https://www.npmjs.com/package/@blinkdotnew/cli) · [SDK](https://www.npmjs.com/package/@blinkdotnew/sdk)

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

Leave out `BLINK_API_KEY` and ask your agent to build something. `blink_project_start` starts a project at once: database, sign-in, pictures and a preview address. It returns two links: one to send to anyone, and one only for you. Open yours within 72 hours and claim the project, or Blink deletes it. `blink_project_claim` gives the link again; within an hour after the claim it says who claimed the project and picks up the new key, which ends after 30 days. How it works: https://blink.new/auth.md

## Use with Grok Build (formerly Cursor)

Add to `~/.cursor/mcp.json`, or to `.cursor/mcp.json` in your project. The app and `grok` in the terminal both read these files:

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

Sign up at [cloud.blink.new](https://cloud.blink.new), then do one of these:

- **Ask your agent to sign in to Blink.** `blink_login` gives it a link and a code to show you; you open the link in any browser. It works from a server or a cloud agent too, at once and without a restart, and `BLINK_API_KEY` stays out of the config.
- **Log in with the CLI**: `npx @blinkdotnew/cli@latest login`. The server and the CLI share one login, in `~/.config/blink/config.toml`.
- **Set a key**: create one on the [API keys](https://cloud.blink.new/api-keys) page (it starts with `blnk_ak_`) and put it in `BLINK_API_KEY`. A key set there wins over a saved login.

## Tools (257)

### Guides

- `blink_guide` — How to use Blink Cloud, topic by topic: the same guides as `blink skills get` in the CLI. Your agent reads it first
- `blink_submit_feedback` — Tell the Blink team what is wrong or missing

### Your account
- `blink_login` — Sign in from any computer: a link and a code for you, and it goes on when you are done
- `blink_logout` — Sign out and end the login's key everywhere
- `blink_whoami` — Person, workspace, plan, role, and what the key may do. Without a login, the projects started here and whether their own key works
- `blink_account_get` — Your profile and preferences
- `blink_account_update` — Change them
- `blink_account_delete` — The page where you delete your account; the tool deletes nothing
- `blink_connected_apps` — Apps such as Claude that you let into this workspace
- `blink_connected_app_disconnect` — End what one of them may do
- `blink_ai_app_allow` — The page where you let an app run AI at your cost
- `blink_needs_person_status` — Whether you have finished a step another tool asked you to do on a page

### Support
- `blink_support_open` — Ask Blink support, with files and about a charge too. You get each answer by email as well
- `blink_support_list` — The tickets your agents opened, or yours too
- `blink_support_get` — A ticket and its answers
- `blink_support_reply` — Write again on a ticket
- `blink_support_solve` — Close a ticket that is solved
### API keys
- `blink_api_key_list` — What each key may do, its limits, what it spent, and what stops it
- `blink_api_key_log` — What a key did with its permissions, and what it was refused
- `blink_api_key_create` — Make a key, with limits; it is saved in a private file, never shown
- `blink_api_key_update` — Rename, limit, pause or resume a key
- `blink_api_key_delete` — End a key, and the ones it made if you say so
- `blink_api_key_permission` — A link for you to let a key buy, manage access or use your connected accounts, or take that away
- `blink_api_key_allow_network` — A link for the owner to let a key work on a new network

### Projects
- `blink_project_start` — Start a project without a Blink account; returns a claim link
- `blink_project_claim` — The claim link again, or the switch to the new key after the claim
- `blink_project_shared_link` — The link anyone may open in the first 72 hours, also after the claim; closes it
- `blink_project_list` — List the projects, up to 100 at once, with how many there are
- `blink_project_create` — Create a web or mobile project: region, visibility, its own data or a data space
- `blink_project_get` — Get one project
- `blink_project_update` — Change name, description, address, icon, badge, visibility, or what the workspace may do in it
- `blink_project_move` — Move a project to another workspace; you agree on one page
- `blink_project_delete` — Delete a project, with its files if you say so
- `blink_project_team_list` — People invited to one project by name
- `blink_project_team_invite` — Invite people to one project
- `blink_project_team_change` — Change a role, take a person out, or cancel an invitation
- `blink_project_export` — The whole project in one folder: database, files, people, settings, live site and code
- `blink_project_keys` — Get the publishable key for the SDK
- `blink_project_keys_list` — Both keys, masked, with when each was made
- `blink_project_keys_rotate` — Replace the publishable or the secret key, after a yes
- `blink_project_webhook_secret` — The secret that signs an agent's webhooks: into a file, or a new one

### Your app's users
- `blink_users_list` — List or search the people who sign in to your app; unnamed until asked
- `blink_users_get` — One person: how they sign in, last seen
- `blink_users_add` — Add a person, or a test account
- `blink_users_action` — Block, unblock, sign out, send a password link, mark verified
- `blink_users_delete` — Delete a person's account in the app

### Database (SQLite)
- `blink_db_query` — Run SQL, on the live or the staging database (up to 1 MB a call)
- `blink_db_create` — Make the database of a project that has none
- `blink_db_schema` — Tables with columns, keys, indexes and who may read and write the rows
- `blink_db_table_change` — Rename or delete a table, change its columns and indexes, with the console's checks
- `blink_db_export` — The whole database as a SQLite file, now or as it was, or one table as CSV or JSON
- `blink_db_restore` — Back to an earlier moment, a file, or before the last restore: shows what changes, then waits for a yes
- `blink_db_kept` — What restores replaced: list, or delete one
- `blink_db_import_csv` — Add the rows of a CSV file to a table, checked first
- `blink_db_staging` — A second database to try changes on: create, status, what differs from live, sync
- `blink_db_staging_apply` — Make the changes in staging live
- `blink_db_staging_copy_rows` — Fill staging with the live rows
- `blink_db_staging_delete` — Delete the staging database

### Data spaces
A data space holds a database, users, files and a backend. Apps in one workspace can share one.

- `blink_data_space_list` — List data spaces and the apps that use each
- `blink_data_space_create` — Create an empty one, before there is any app
- `blink_data_space_connect` — Connect an app to one
- `blink_data_space_disconnect` — Give an app back its own data
- `blink_data_space_rename` — Rename one
- `blink_data_space_delete` — Delete one that no app uses

### Environment variables
- `blink_env_list` — List the names
- `blink_env_set` — Set a variable, also from a file
- `blink_env_reveal` — Show one value, when you ask for it
- `blink_env_import` — Save every variable of a `.env` file
- `blink_env_export` — Write them into a `.env` file; the values stay out of the conversation
- `blink_env_delete` — Delete a variable, after a yes

### Auth configuration
- `blink_auth_get_config` — Get sign-in settings
- `blink_auth_set_config` — Change providers, mode, sign-ups, email verification
- `blink_auth_brand` — Your name, logo and color on the sign-in page and in its emails
- `blink_auth_credentials_set` — Sign people in with your own Google, GitHub, Microsoft or Apple app
- `blink_auth_credentials_remove` — Go back to Blink's app for a provider

### Backend
- `blink_backend_deploy` — Deploy a Hono server. Needs the Business plan (from $40 a month), Pro or Max
- `blink_backend_status` — Check the deployment
- `blink_backend_logs` — Read request logs
- `blink_backend_requests` — Count requests, failures and speed, by route
- `blink_backend_deploys` — List past backend deploys
- `blink_backend_redeploy` — Put an earlier one live again, or see first what would change
- `blink_backend_download` — Save the source of one in your project's folder
- `blink_backend_set` — Turn the backend off or on, or let only the CLI, MCP and API deploy it
- `blink_backend_domain` — Its own address, such as api.example.com: list, add, verify, remove

### Logs and visitors
- `blink_logs` — Read requests, console lines, jobs and deploys in one list. Filter by time, text or errors only
- `blink_analytics` — Read visits, pages, sources and countries (Starter plan or higher)

### Deploys
- `blink_deploy` — Send a built folder of your project to a preview, or to the live address (Starter plan or higher)
- `blink_deployments` — List past deployments, or read one with its whole error
- `blink_go_live_status` — Whether a site that waited for a plan is live now
- `blink_rollback` — Put an earlier production deployment live again, without a build (Starter plan or higher)
- `blink_promote` — Make the newest preview live, without a build (Starter plan or higher)

`blink_deploy` sends files only from inside your project: the folder your editor has open, else the folder the server was started in. If your client starts it somewhere else, set `BLINK_PROJECT_DIR` to the project's folder in `env`. It never uploads `.env` files, other dotfiles, `.git` or `node_modules`.

### Hosting
- `blink_hosting_status` — Check hosting state and address
- `blink_hosting_activate` — Publish the Blink builder's version (Starter plan or higher). Not for sites sent with `blink_deploy` or `blink deploy --prod`
- `blink_hosting_deactivate` — Take the site offline
- `blink_hosting_reactivate` — Turn hosting on again
- `blink_hosting_plan` — See the hosting plan and prices, or change it. The price comes first
- `blink_hosting_traffic` — Compare this month's visits with what the plan includes
- `blink_hosting_set` — Switch visitor analytics or search engine indexing on or off

### Domains
- `blink_domains_list` — List a project's domains
- `blink_domains_add` — Add a domain bought elsewhere (Starter plan or higher). The price comes first
- `blink_domains_verify` — Check its DNS and certificate, or wait until it opens
- `blink_domains_set_dns` — Get its DNS records added: one link where a person signs in at the DNS provider, or the records
- `blink_domains_set` — Make it the main address, or let the site live at www
- `blink_domains_search` — Search domains to buy: a whole name first, then the same word under other endings
- `blink_domains_remove` — Remove a domain
- `blink_domains_purchase` — Buy a domain with the card on file. The price comes first (Starter plan or higher)
- `blink_domains_connect` — Connect a domain bought on Blink, by name
- `blink_domains_my` — List the domains bought on Blink
- `blink_domains_renew` — Pay one more year now. The price comes first
- `blink_domains_auto_renew` — Renew it every year by itself, or stop that
- `blink_domains_transfer_in` — Move a domain bought elsewhere to Blink. The price comes first
- `blink_domains_transfer_out` — Unlock a domain and email its transfer code to its owner
- `blink_domains_contact` — See or save who your domains are registered to
- `blink_domains_owner` — The registrar's check of the owner's email: see it, send it again, change the address
- `blink_domains_dns_list` — The DNS records of a domain bought on Blink
- `blink_domains_dns_change` — Add, update or delete one
- `blink_domains_order` — How far an order or a transfer is; call off one that is not paid
- `blink_purchases` — What was bought without a browser, and what waits for you; call one off

### Email
- `blink_email_domains` — List the domains a project sends from, with senders and DNS records
- `blink_email_domain_add` — Add one. Needs the Business plan (from $40 a month), Pro or Max. The price comes first
- `blink_email_domain_verify` — Look for its DNS records, or wait for them
- `blink_email_domain_set` — Use one of another project of the workspace, or show mail.example.com as example.com
- `blink_email_domain_remove` — Stop sending from one
- `blink_email_sender` — Add, change or remove an address
- `blink_email_test` — Send a test, to yourself or from your domain
- `blink_email_sent` — See what became of the emails of the last 30 days. Addresses only when asked for
- `blink_email_look` — See or change how sign-in emails look

### Queue and cron
- `blink_queue_enqueue` — Send a task. Needs the Business plan (from $40 a month), Pro or Max
- `blink_queue_schedule` — Create or change a cron schedule
- `blink_queue_list` — List tasks
- `blink_queue_stats` — Counts by status
- `blink_queue_cancel` — Cancel a waiting task
- `blink_queue_schedules` — List schedules
- `blink_queue_dlq` — List dead tasks
- `blink_queue_get` — Get one task, or wait until it is over
- `blink_queue_rerun` — Run a finished task again
- `blink_queue_create_queue` — Create a named queue
- `blink_queue_list_queues` — List named queues
- `blink_queue_delete_queue` — Delete a named queue
- `blink_queue_schedule_run` — Run a schedule once now
- `blink_queue_schedule_pause` — Pause a schedule
- `blink_queue_schedule_resume` — Resume a schedule
- `blink_queue_schedule_delete` — Delete a schedule
- `blink_queue_dlq_retry` — Send a dead task again
- `blink_queue_dlq_delete` — Delete one dead task, or all of them

### Storage
- `blink_storage_list` — List a folder, or every file below it
- `blink_storage_upload` — Upload a file or text; says who can read it
- `blink_storage_download` — Save a stored file on this computer
- `blink_storage_url` — Get a link to a file: permanent for a public one, 15 minutes for a private one
- `blink_storage_move` — Move, rename, make public or private; a file or a whole folder
- `blink_storage_delete` — Delete files or a whole folder, after a yes

### Realtime
- `blink_realtime_publish` — Publish an event to a channel
- `blink_realtime_presence` — See who is in a channel
- `blink_realtime_messages` — Read the messages a channel still holds

### Knowledge base (RAG)
- `blink_rag_search` — Search, or ask with an AI answer
- `blink_rag_collections` — List collections
- `blink_rag_collection_create` — Make a collection
- `blink_rag_collection_delete` — Delete a collection with its documents, after a yes
- `blink_rag_documents` — List documents and whether each can be found yet
- `blink_rag_upload` — Add a file or text, wait until it can be found, replace the version before
- `blink_rag_document_delete` — Delete a document, after a yes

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
- `blink_connector_connect` — One link that connects an account, and which one came
- `blink_connector_accounts` — Every connected account, on or off for this project
- `blink_connector_switch` — Let the project use a service, or not; choose the default account
- `blink_connector_disconnect` — End an account for the whole workspace, its AI agents too
- `blink_connector_linked` — List the accounts that are on
- `blink_connector_status` — Check one provider

### GitHub (only for apps made in the Blink app builder)
- `blink_github_link` — Link a project to a repository, or show the link
- `blink_github_branch` — List branches, switch to one, make one
- `blink_github_sync` — Push or pull
- `blink_github_auto_push` — Whether every new version is pushed by itself
- `blink_github_unlink` — Take the link away

### Versions (only for apps made in the Blink app builder)
- `blink_versions_list` — List versions saved in the app builder (not site deployments)
- `blink_versions_save` — Save a version
- `blink_versions_restore` — Put the builder's files back to a version

### Workspace, credits and security
- `blink_workspace_list` — The workspace in use, and those this computer has a login to
- `blink_credits` — Credits left, and what you used this month
- `blink_security_get` — Get the security policy
- `blink_security_set` — Say whether a module needs sign-in, and what one person may spend on AI a day
- `blink_security_check` — Find what is open to others, before a launch
- `blink_security_table` — Who can read and write one table
- `blink_security_rls` — The rule for tables without one
- `blink_security_apply` — Save the whole policy at once, after showing what it changes
- `blink_cors_set` — Set the websites that need no key
- `blink_workspace_create` — Create a workspace, with a saved login to it
- `blink_workspace_switch` — Work in another workspace from now on
- `blink_workspace_members` — List members and open invitations
- `blink_workspace_invite` — Invite people
- `blink_workspace_invitation` — Send an invitation again, or cancel it
- `blink_workspace_invite_link` — The link that lets people join: show, set, renew, off
- `blink_workspace_member_change` — Change a role, or remove a member
- `blink_workspace_update` — Rename the workspace, change its address or logo
- `blink_workspace_hand_over` — Make another member the owner; you agree on one page
- `blink_workspace_leave` — Leave the workspace
- `blink_workspace_delete` — Delete the workspace
- `blink_cors_get` — List the websites that need no key
- `blink_usage` — Your use by hour, day, week or month, or by project, model, day and call; everybody's for the owner and admins

### Filling the balances

The first call gives the price, the second buys. A repeated call never buys twice. Without a card on file the answer is one link where a person pays.

- `blink_credits_buy` — Buy credits with the card on file
- `blink_credits_reload` — Read or set automatic reload of credits
- `blink_ai_balance_add` — Add dollars to the AI balance with the card on file
- `blink_ai_balance_reload` — Read or set automatic reload of the AI balance
- `blink_project_credits` — Let a project that a coding agent started spend your credits

### Plan and billing

The first call of what is paid gives the price, the second charges it. A repeated call never charges twice. Ending the plan and typing in a card are done by a person, on one link.

- `blink_plan` — The plan, what happens to it next, and the plans above it with their prices
- `blink_plan_upgrade` — Buy a first plan, a bigger one, or a year of it, with the card on file
- `blink_plan_link` — One link where the owner ends the plan or keeps it
- `blink_billing_invoices` — Invoices, with links to each page, PDF and receipt
- `blink_billing_purchases` — Everything that was paid or refunded
- `blink_billing_pay` — Pay an open invoice with the card on file
- `blink_billing_details` — See or change the billing email, name, address and tax IDs
- `blink_billing_cards` — The cards on file, one link to add a card, and removing the backup card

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

- [Blink Cloud](https://cloud.blink.new) — Sign up and open the console
- [Documentation](https://cloud.blink.new/docs)
- [CLI](https://www.npmjs.com/package/@blinkdotnew/cli) — Terminal companion
- [SDK](https://www.npmjs.com/package/@blinkdotnew/sdk) — Client-side SDK

## License

MIT
