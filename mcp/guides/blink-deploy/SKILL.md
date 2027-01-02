---
name: blink-deploy
description: Build and deploy Blink apps to production. Preview vs production deploys, past deploys and going back to one, static site hosting.
metadata:
  short: "Build, preview, go live, roll back"
  commands: "deploy deployments rollback promote hosting analytics"
---

Build the site, then send the folder with `blink deploy`.

`--prod` puts the site live for everyone and needs the Starter plan or higher. On Free, deploy a preview, and tell the user what a live site costs before you use `--prod`. A site that was live on Free before January 2, 2027 stays live and is updated as before.

**When `--prod` answers "ready to go live":** the build is stored, and the command ends with exit code 9 and one link, `needs_person.url`. Show the user that link and the preview. The site goes live by itself once they have chosen a plan, so never deploy it again. **Until it is live, every new preview replaces the build that goes live.** So send no preview of something half done while they decide. With `--wait` the command waits for them and prints the live address. It ends with exit code 0 once they have paid: with `--json`, `status` is `live`, or `going_live` or `confirming_payment` when the address opens a little later. When the plan is there but something stops the site, it ends and says what.

## Getting Started

```bash
# Build your app
npm run build

# Live, for everyone: Starter plan or higher. Name the project to avoid "No project context" errors
blink deploy <project_id> ./dist --prod

# Or link the folder once; then ./dist, ./build or ./out is found by itself
blink link <project_id>
blink deploy --prod

# A preview: only people in the project can open it, on every plan
blink deploy
```

That's it. Don't activate hosting after this (see "Two hosting systems").

## Go Back to an Earlier Deploy

```bash
blink deployments                  # past deploys: id, name, commit, status
blink deployments get <deployment_id>   # one of them, with its whole error
blink rollback                     # put the one before the current live again, without a build
blink rollback <deployment_id>     # ...or this one
blink promote                      # make the newest preview live, without a build
```

Both need the Starter plan or higher, unless the site was live on Free before January 2, 2027. They change the live site within a minute. **Site and backend go back separately:** the database and the backend stay as they are, so check that the older site still fits them. To take the backend back too: `blink backend deploys`, then `blink backend redeploy <deploy_id>`. To undo a rollback, roll back to the newer deploy.

Blink keeps the files of the last 10 production deploys, up to 1 GB. For an older one `blink rollback` changes nothing and prints the commands to deploy its code again (with `--json`: `"rolled_back": false` and `commands`). Run them.

**Versions are something else.** `blink versions`, `blink_versions_list`, `blink_versions_save` and `blink_versions_restore` work on the files saved in the Blink builder. A restore never changes the live site.

## A project nobody has claimed yet

`blink deploy` (without `--prod`) works before the claim, and its answer has two links. Hand both to the user and say which is which, as
`tell_your_person` does: `share.url` is for anyone and opens after a short notice, `claim.url` is only for them. To read the page yourself, use the
`curl` command in the answer's `open_without_notice`: its header is for this project alone. In a browser test, click "Open the preview" once and
don't set the header: it would go to core.blink.new too, which refuses it. `--prod`, and files other than pages, scripts, styles, pictures and
fonts, answer `CLAIM_REQUIRED`: run `blink claim` and give the user the link.

The shared link goes on opening for 72 hours from the start of the project, also after the claim (`shared_link` in the answer of a deploy). It
then shows the version from before the claim. What you deploy later is at `url`, for members of the project only. The link ends earlier when the
owner closes it (`blink project shared-link --close`), puts the app live or makes it private. `blink deploy --prod` puts the site live, from the
Starter plan.

## Two hosting systems — do NOT mix them

Blink has two separate hosting paths. **Never run `blink hosting activate` or call the
`blink_hosting_activate` MCP tool after `blink deploy --prod`.** Both would replace your site, so both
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
| Scenario | Command | URL | Plan |
|----------|---------|-----|------|
| App built externally (Vite/Next/React) | `blink deploy <id> ./dist --prod` | `{slug}.blinkpowered.com` | Starter or higher |
| App built in Blink AI editor | `blink_hosting_activate` | `{slug}.blinkpowered.com` | Starter or higher |
| Preview, for project members only | `blink deploy <id> ./dist` (no --prod) | `{projectId}.blinkusercontent.com` | Every plan |

## Deploy Pipeline

```
1. npm run build          → generates ./dist (or .next, out/, build/)
2. blink deploy ./dist    → uploads to Blink hosting
3. URL printed            → {projectId}.blinkusercontent.com (preview), or {slug}.blinkpowered.com with --prod (or custom domain)
```

## Preview vs Production

| Flag | Who can open it | URL | Plan |
|------|-----------------|-----|------|
| (none) | Only people in the project, after they sign in to Blink. Never give it to a customer | `{projectId}.blinkusercontent.com` | Every plan |
| `--prod` | Anyone | `{slug}.blinkpowered.com` + custom domains | Starter or higher |

- A project has one preview address. Each preview deploy replaces the last one, and so does a save in the Blink builder.
- `--prod` doesn't change the preview, and a preview doesn't change the live site.

## Who visits the site

```bash
blink analytics                    # visits, pages, sources, countries of the last 7 days
blink analytics --range 30d --json # every list, and the numbers over time
```

It counts the live site without bots, not the preview. Needs the Starter plan or higher.

## The hosting plan of a site from the Blink builder

```bash
blink hosting plan                 # the plan now, and what the bigger ones cost
blink hosting plan 200k            # change it: asks with the price; a script needs --yes
blink hosting traffic              # visits this month against the plan
blink hosting analytics off        # stop counting visitors
blink hosting indexing off         # ask search engines not to list the site
```

A plan spends credits. Tell the user the price and let them decide.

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

The backend has its own deploy command — see `blink skills get backend`.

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
| The live site is still the old one | A deploy without `--prod` changes only the preview. Run it with `--prod`, which needs the Starter plan or higher |
| Visitors see "Sign in to view" | They have the preview address. Give them the live one |
