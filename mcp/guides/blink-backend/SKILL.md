---
name: blink-backend
description: Blink Backend — Hono server on CF Workers for webhooks, server-side secrets, custom APIs. Environment variables and server secrets. Needs the Business plan (from $40 a month), Pro or Max.
metadata:
  short: "Server code, webhooks, secrets"
  commands: "backend env functions logs"
---

## MCP Tools

`blink_backend_status` · `blink_backend_deploy` · `blink_backend_logs`

## When to Use

- **Prefer SDK** for auth, db, storage, AI (~95% of cases)
- **Use backend** for: webhooks, server-side secrets, third-party callbacks, heavy processing
- **Never** create a backend just for CRUD — use `blink.db` instead

## Getting Started

```bash
# Is there a backend, and does the plan include one? (Business, Pro or Max)
blink backend status

# Create the entry point
mkdir -p backend
# Write backend/index.ts (see below)

# Deploy
blink backend deploy

# What happened: requests, console lines, jobs and deploys in one list
blink logs --since 1h
```

## Structure

```
backend/
├── index.ts          ← REQUIRED: export default Hono app
├── routes/
│   ├── stripe.ts
│   └── webhooks.ts
└── lib/
    └── auth.ts
```

## `backend/index.ts` (Required Entry Point)

```typescript
import { Hono } from "hono"
import { cors } from "hono/cors"
import { createClient } from "@blinkdotnew/sdk"

const app = new Hono()
app.use("*", cors())

const getBlink = (env: Record<string, string>) =>
  createClient({
    projectId: env.BLINK_PROJECT_ID,
    secretKey: env.BLINK_SECRET_KEY,  // server key, not publishableKey
  })

app.get("/health", (c) => c.json({ ok: true }))

app.post("/api/example", async (c) => {
  const blink = getBlink(c.env as Record<string, string>)
  const body = await c.req.json()
  return c.json({ success: true })
})

export default app
```

## Secrets

**Already there** (never hardcode): `BLINK_PROJECT_ID`, `BLINK_SECRET_KEY` and `BLINK_BACKEND_AI_KEY`. A backend gets no publishable key: call Blink with `BLINK_SECRET_KEY` or the caller's token.

**Your own secrets** (third-party keys): set them, deploy again, and read them as `c.env.STRIPE_KEY`.

```bash
blink env set STRIPE_KEY sk_live_xxx     # or --from-file key.pem, or pipe the value in
blink env get STRIPE_KEY --reveal        # one value; ask the user before you print a secret
blink env list                     # names only; values stay hidden without --reveal
blink env push .env                # many at once
blink env delete OLD_KEY --yes
```

MCP: `blink_env_set` · `blink_env_list` · `blink_env_delete`

## JWT Verification

```typescript
app.post("/api/protected", async (c) => {
  const blink = getBlink(c.env as Record<string, string>)
  const auth = await blink.auth.verifyToken(c.req.header("Authorization"))
  if (!auth.valid) return c.json({ error: auth.error }, 401)
  return c.json({ userId: auth.userId })
})
```

## Calling from Frontend

```typescript
// Direct fetch
const res = await fetch("https://{projectId8}.backend.blink.new/api/example", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ key: "value" }),
})

// Via SDK
const data = await blink.functions.invoke("api/example", { body: { key: "value" } })
```

`projectId8` = last 8 chars of the full project ID.

## Deployment Flow

```bash
# 1. Check eligibility
blink backend status

# 2. Write backend/index.ts

# 3. Deploy (reads all backend/ files, bundles with esbuild, deploys to CF Workers)
blink backend deploy

# 4. URL is printed: https://{projectId8}.backend.blink.new
```

## Earlier versions, off and on, own address

```bash
blink backend deploys                                 # the last 20, with their ids
blink backend redeploy <deploy_id> --plan             # what would change; variables its code reads that have no value
blink backend redeploy <deploy_id>                    # live again, from the files Blink kept. Data and variables stay
blink backend download --output live-backend.zip      # the source that runs now
blink backend disable --yes                           # off: API, webhooks and jobs stop, everywhere within a minute. Nothing is lost
blink backend enable                                  # on again within a minute, with the code that ran last
blink backend cli-only on                             # the Blink builder's copy never replaces a CLI deploy

blink backend domains add api.example.com             # prints the DNS records to add
blink backend domains verify api.example.com --wait   # until it answers with its certificate
```

`redeploy` builds the version again, so it can take a few minutes. Only the backend goes back: the site has `blink rollback`. A failed build changes nothing. Ask the user before you turn a live backend off.

## Logs and numbers

```bash
blink logs --errors --since 24h            # what went wrong: 4xx and 5xx, console errors, failed jobs and deploys
blink logs --search /api/orders            # a path, a message, an error or a name
blink logs --source backend --follow       # live, until Ctrl-C
blink logs --limit 1000 --json             # newest first; "next_until" is the --until for older lines
blink backend requests --hours 24          # how many, and how many failed
blink backend routes --days 7              # each route with its requests, 5xx answers and speed
```

- After a deploy, check it: `blink logs --errors --since 5m --exit-code` exits 1 when there is a line, and 7 when a part of the log could not be read.
- **Alerts:** a message when something fails, with cron or from the backend itself, ready to copy: `blink skills get backend --ref alerts`.
- An agent shouldn't leave `--follow` running. With `--exit-code` it ends at the first line.
- Log lines hold what the app's users sent. Read only what you need, and don't copy them into a commit, an issue or a chat.
- `unread` in the answer names a source that did not answer. Its lines are missing, so don't read that as "nothing happened".

## Common Errors


| Error                  | Cause                  | Fix                                   |
| ---------------------- | ---------------------- | ------------------------------------- |
| `BACKEND_REQUIRES_PRO` | Free or Starter plan | Tell the user: it needs the Business plan (from $40 a month), Pro or Max |
| `MISSING_ENTRYPOINT`   | No `backend/index.ts`  | Create with `export default app`      |
| CORS error             | Missing middleware     | Add `app.use("*", cors())`            |
| 401 on blink-apis      | Wrong key              | Use `secretKey`, not `publishableKey` |


## Checklist

- `backend/index.ts` exports `default app`
- `app.use("*", cors())` present
- Uses `secretKey` in `createClient` (not publishableKey)
- Deployed with `blink backend deploy`
- AbortController timeout on all external `fetch()` calls
