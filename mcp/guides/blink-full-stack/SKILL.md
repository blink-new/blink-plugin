---
name: blink-full-stack
description: End-to-end guide for building and shipping a Blink app. Project setup, SDK init, auth, database, backend, deploy, and custom domains. The order of the steps, and the guide for each.
metadata:
  short: "A whole app, step by step"
---

## Prerequisites

Before building, ensure the Blink CLI is installed and authenticated:

```bash
npm install -g @blinkdotnew/cli
blink login
```

If `blink` is not installed, run the install command first. `blink login` opens the browser to create a workspace API key — follow the prompts and it saves credentials locally.

**No account?** Don't stop. One command starts a project that works at once, and the user claims it later:

```bash
npx @blinkdotnew/cli@latest init --template web --yes --json   # empty folder: starter, .env, project
npx @blinkdotnew/cli@latest claim --json                              # the same claim.url again: give it to the user
```

Until the claim it has a database (10,000 written rows, plain SQL), sign-in, pictures and `blink deploy` to a preview address. Realtime, AI, email, environment variables, `--prod`, domains and a backend answer `CLAIM_REQUIRED`. Nobody claims it within 72 hours: Blink deletes it. In a folder that already names a Blink project, `init` stops: ask the user to run `blink login`.

**Plain SQL before the claim** is one table in each statement. `CREATE TABLE` takes `CHECK` with fixed values, such as `CHECK (status IN ('new', 'paid') AND amount >= 0)`. Joins, subqueries, `GROUP BY`, `REFERENCES`, `RETURNING`, views and triggers work after the claim. SQL that has to wait answers `SQL_PLAIN_BEFORE_CLAIM`: nothing of it ran, and the message says what to write instead. Change it, send all of it again and go on. Nobody has to claim the project for that. SQL answers `CLAIM_REQUIRED` only once the database has reached a limit, such as the 10,000 written rows.

## Overview

This is the master guide for building a full-stack Blink app from zero to production. Each step names the guide with the details.

## Step 1 — Project Setup

```bash
# Install SDK in your app directory
bun add @blinkdotnew/sdk
```

Or use MCP tools:
0. No account: `blink_project_start` — starts a project without one and returns its id, publishable key and the link for the user; skip the rest
1. `blink_project_create` — creates the project, returns `id`
2. `blink_project_keys` — returns the `publishableKey` (`blnk_pk_...`) — **call this after create**

## Step 2 — SDK Initialization

```typescript
import { createClient } from '@blinkdotnew/sdk'

export const blink = createClient({
  projectId: process.env.NEXT_PUBLIC_BLINK_PROJECT_ID || 'your-project-id',
  publishableKey: process.env.NEXT_PUBLIC_BLINK_PUBLISHABLE_KEY || 'blnk_pk_xxx',
  auth: { mode: 'managed' },
})
```

Env var prefixes by framework: `NEXT_PUBLIC_` (Next.js), `VITE_` (Vite), `EXPO_PUBLIC_` (Expo).

**Why fallbacks?** If env vars are undefined, the SDK fails silently and the app hangs.

## Step 3 — Authentication

```typescript
blink.auth.login()  // managed mode — redirects to hosted auth
// OR headless mode for custom UI:
await blink.auth.signInWithEmail(email, password)
```

→ Details: `blink skills get auth`

## Step 4 — Database

```bash
# Create tables via CLI
blink db query "CREATE TABLE todos (id TEXT PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(16)))), title TEXT NOT NULL, user_id TEXT, is_completed INTEGER DEFAULT 0, created_at TEXT DEFAULT (datetime('now')))"
```

```typescript
const todos = await blink.db.todos.list({
  where: { userId: user.id },
  orderBy: { createdAt: 'desc' },
})
```

→ Details: `blink skills get database`

## Step 5 — Backend (Business, Pro or Max)

Write `backend/index.ts` with a Hono server for webhooks, secrets, server logic.

```bash
blink backend deploy
```

→ Details: `blink skills get backend`

## Step 6 — Deploy

A live site needs the Starter plan or higher. On Free, leave out `--prod` for a preview that the people in the project can open.

```bash
npm run build
# Always pass project ID explicitly
blink deploy <project_id> ./dist --prod
# → site is live immediately at https://{project_slug}.blinkpowered.com
# The CLI prints the URL. Do NOT call blink_hosting_activate after this.
```

**Do NOT call `blink_hosting_activate`** — it publishes the Blink builder's version over your files.

→ Details: `blink skills get deploy`

## Step 7 — Save Project Context

`blink init` and `blink link` write the lines about Blink into `AGENTS.md`: the project's id, the rules and which guide to load. Add below them what only this app has: its live address, its tables and whether sign-in is managed or headless. Never write a `blnk_sk_` or `blnk_ak_` key there.

## Step 8 — Custom Domain

```bash
blink domains add myapp.com
# The DNS records are on the console's Domains page: blink open domains
blink domains verify myapp.com --wait   # until it opens with its certificate
```

→ Details: `blink skills get domains`

## Key Rules

1. **camelCase everywhere** in SDK code — `userId`, `createdAt` (auto-converts to snake_case)
2. **Boolean values** from SQLite are `"0"`/`"1"` strings — use `Number(val) > 0`
3. **IDs are strings**, never numbers — `"todo_abc123"` format
4. **Auth required** for most SDK modules — set up auth before DB/storage calls

## Supported Frameworks

**Frontend**: React (Vite), Next.js (static export), Vue, Svelte, Astro, Expo React Native, plain HTML/CSS/JS

**Backend**: TypeScript/JavaScript only, written with Hono
