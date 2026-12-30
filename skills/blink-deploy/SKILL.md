---
name: blink-deploy
description: Build and deploy Blink apps to production. Preview vs production deploys, past deploys and going back to one, static site hosting.
---

Build the site, then send the folder: `blink deploy` in a terminal, or the `blink_deploy` MCP tool. Both send the same files.

## Getting Started

```bash
# Build your app
npm run build

# To production: anyone can open it. Name the project to avoid "No project context" errors
blink deploy <project_id> ./dist --prod

# Or link the folder once; then ./dist, ./build or ./out is found by itself
blink link <project_id>
blink deploy --prod

# A preview: only people in the project can open it
blink deploy
```

With MCP: `blink_deploy` with `projectId`, `folder` (`./dist`) and `production: true` for the live address. It takes only folders inside the project. A client that starts the server somewhere else needs `BLINK_PROJECT_DIR` in its env.

That's it. Don't activate hosting after this (see "Two hosting systems").

## Go Back to an Earlier Deploy

```bash
blink deployments                  # past deploys: id, name, commit, status
blink rollback                     # put the one before the current live again, without a build
blink rollback <deployment_id>     # ...or this one
blink promote                      # make the newest preview live, without a build
```

The MCP tools `blink_deployments`, `blink_rollback` and `blink_promote` do the same.

Both change the live site within a minute. The database and the backend stay as they are, so check that the older site still fits them. To undo a rollback, roll back to the newer deploy.

Blink keeps the files of the last 10 production deploys, up to 1 GB. For an older one `blink rollback` changes nothing and prints the commands to deploy its code again (with `--json`: `"rolled_back": false` and `commands`). Run them. A CLI older than 0.19 only prints commands: update it with `npm i -g @blinkdotnew/cli`.

**Versions are something else.** `blink versions`, `blink_versions_list`, `blink_versions_save` and `blink_versions_restore` work on the files saved in the Blink builder. A restore never changes the live site.

## A project nobody has claimed yet

`blink deploy` (without `--prod`) works before the claim. The address shows people a short notice first. To read the page yourself, use the
`curl` command in the answer's `open_without_notice`: its header is for this project alone. In a browser test, click "Open the preview" once and
don't set the header: it would go to core.blink.new too, which refuses it. `--prod`, and files other than pages, scripts, styles, pictures and
fonts, answer `CLAIM_REQUIRED`: run `blink claim` and give the user the link. After the claim the preview opens to members only, and
`blink deploy --prod` publishes.

## Two hosting systems — do NOT mix them

Blink has two separate hosting paths. **Never run `blink hosting activate` or call the
`blink_hosting_activate` MCP tool after `blink deploy --prod` or `blink_deploy`.** Both would replace your site, so both
refuse until you pass `--yes` or `replaceDeployedSite: true`. Pass it only when the user wants the
builder's version live.

### Path A — CLI deploy (for externally-built apps)
```bash
blink deploy <project_id> ./dist --prod
# → live immediately at https://{project_slug}.blinkpowered.com
# → NO further steps needed. Do NOT run `blink hosting activate` or call blink_hosting_activate.
```
The URL is printed by the CLI after deploy. `blink_hosting_status` will keep showing `inactive`
permanently for a CLI-deployed project — the deploy route never writes that field, so this isn't a
transient lag to wait out. The real cause is the project's billing lifecycle, not deploy state; the
site is live regardless. **Do not "fix" an `inactive` status by running hosting activation** — see
above.

### Path B — Blink sandbox activation (for projects built in the Blink AI editor)
```bash
blink_hosting_activate  # only for sandbox-based projects
# → triggers a fresh build from the Blink sandbox and deploys
```

**Why you must not mix them:**  
`blink_hosting_activate`, `blink_hosting_reactivate` and `blink hosting update` publish the version saved in the Blink builder to the same address and **overwrite** what `blink deploy --prod` uploaded. For an app built elsewhere, that version is an empty template.

### Summary
| Scenario | Command | URL |
|----------|---------|-----|
| App built externally (Vite/Next/React) | `blink deploy <id> ./dist --prod` | `{slug}.blinkpowered.com` |
| App built in Blink AI editor | `blink_hosting_activate` | `{slug}.blinkpowered.com` |
| Preview, for project members only | `blink deploy <id> ./dist` (no --prod) | `{projectId}.blinkusercontent.com` |

## Deploy Pipeline

```
1. npm run build          → generates ./dist (or .next, out/, build/)
2. blink deploy ./dist    → uploads to Blink hosting
3. URL printed            → {projectId}.blinkusercontent.com (preview), or {slug}.blinkpowered.com with --prod (or custom domain)
```

## Preview vs Production

| Flag | Who can open it | URL |
|------|-----------------|-----|
| (none) | Only people in the project, after they sign in to Blink. Never give it to a customer | `{projectId}.blinkusercontent.com` |
| `--prod` | Anyone | `{slug}.blinkpowered.com` + custom domains |

- A project has one preview address. Each preview deploy replaces the last one, and so does a save in the Blink builder.
- `--prod` doesn't change the preview, and a preview doesn't change the live site.

## Framework Build Outputs

| Framework | Build Command | Output Dir |
|-----------|--------------|------------|
| React (Vite) | `vite build` | `./dist` |
| Next.js (`output: 'export'`) | `next build` | `./out` |
| Vue | `vite build` | `./dist` |
| Svelte | `vite build` | `./build` |
| Astro | `astro build` | `./dist` |
| Plain HTML/CSS/JS | — | `./` |

For Next.js static export, ensure `next.config.ts` has `output: 'export'`.

## Backend Deploy

Backend (Hono on CF Workers) has its own deploy command — see `blink-backend` skill.

```bash
blink backend deploy
```

## Full Production Checklist

```bash
# 1. Ensure env vars are set
# 2. Build
npm run build

# 3. Deploy frontend
blink deploy ./dist --prod

# 4. Deploy backend (if applicable)
blink backend deploy

# 5. Set up custom domain (optional)
blink domains add myapp.com
```

## Common Issues

| Issue | Fix |
|-------|-----|
| Empty deploy | Check build output directory exists and has files |
| 404 after deploy | Verify correct output dir (`dist/`, `out/`, `build/`) |
| Env vars missing | Set secrets in project settings before build |
| The live site is still the old one | A deploy without `--prod` changes only the preview. Run it with `--prod` |
| Visitors see "Sign in to view" | They have the preview address. Give them the production one |

<!-- BEGIN GENERATED: troubleshooting (bun scripts/agent-docs/sync-skill-docs.ts; do not edit by hand) -->
## Troubleshooting

Blink Cloud error bodies carry `code`, `hint`, `docs`, `retryable` and `request_id` beside the `error` text. Do what `hint` says first; fetch `docs` (markdown) for the full fix. Every code: https://blink.new/docs/errors.md

- **`cors_origin_not_allowed`** (HTTP 403, don't retry as is): Pass the project's publishable key (blnk_pk_...) as publishableKey in createClient: then any origin is accepted. Or allow the origin: `blink cors get <project>`, then `blink cors set <project> --origins <current...> <origin>` (set replaces the list). [Details](https://core.blink.new/errors/CORS_ORIGIN_NOT_ALLOWED.md)
<!-- END GENERATED: troubleshooting -->
