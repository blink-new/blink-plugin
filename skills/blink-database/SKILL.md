---
name: blink-database
description: Database CRUD with automatic camelCase conversion. Create, list, update, delete, upsert, count, exists. Raw SQL via CLI. Boolean handling for SQLite.
---

## MCP Tools

`blink_db_query` · `blink_db_schema`

- **`blink_db_query`** — Run any SQL (SELECT, INSERT, UPDATE, DELETE, CREATE TABLE, etc.), up to 1 MB a call
- **`blink_db_schema`** — Every table with the SQL that created it: columns, types, defaults and keys

Both take `env: "staging"` for the staging database.

## Getting Started

```bash
# Create a table
blink db query "CREATE TABLE todos (id TEXT PRIMARY KEY, title TEXT NOT NULL, user_id TEXT, is_completed INTEGER DEFAULT 0, created_at TEXT DEFAULT (datetime('now')))"

# Inspect schema
blink db query "SELECT name FROM sqlite_master WHERE type='table'"

# Run any SQL
blink db query "SELECT * FROM todos LIMIT 10"

# Run a SQL file
blink db exec schema.sql
```

**Large files.** A file up to about 1 MB runs as one change: if a statement fails, nothing is saved. `blink db exec` sends a larger one in parts, and each part is one change. If one fails, the parts before it are saved, and the error gives the command to go on with (`--from-statement <n>`). Don't run the whole file again: that adds the saved rows twice.

## Staging Database

Try a schema change on a copy before the live database. Someone makes the copy on the console's Database page (`blink open database`). It needs the Business plan (from $40 a month), Pro or Max.

```bash
blink db exec migration.sql --env staging
blink db query "SELECT count(*) FROM todos" --env staging
```

**Without `--env staging`, every command changes the live database.**

## Automatic Case Conversion

SDK converts camelCase ↔ snake_case automatically. **Always use camelCase in code.**

```typescript
// ✅ Correct
await blink.db.emailDrafts.create({ userId: user.id, createdAt: new Date() })

// ❌ Wrong — never use snake_case in SDK calls
await blink.db.email_drafts.create({ user_id: user.id })
```

## CRUD Operations

```typescript
// Create (ID auto-generates as string)
const todo = await blink.db.todos.create({ title: 'Learn Blink', userId: user.id, isCompleted: false })

// Get by ID
const todo = await blink.db.todos.get('todo_12345')

// List with filtering
const todos = await blink.db.todos.list({
  where: { AND: [{ userId: user.id }, { OR: [{ status: 'open' }, { priority: 'high' }] }] },
  orderBy: { createdAt: 'desc' },
  limit: 20,
  offset: 0,
})

// Update
await blink.db.todos.update('todo_12345', { isCompleted: true })

// Delete
await blink.db.todos.delete('todo_12345')

// Upsert
await blink.db.todos.upsert({ id: 'todo_12345', title: 'Updated', userId: user.id })

// Count / Exists
const count = await blink.db.todos.count({ where: { userId: user.id } })
const exists = await blink.db.todos.exists({ where: { id: 'todo_12345' } })
```

### Batch Operations

```typescript
await blink.db.todos.createMany([{ title: 'Task 1', userId: user.id }, { title: 'Task 2', userId: user.id }])
await blink.db.todos.updateMany([{ id: 'todo_1', isCompleted: true }, { id: 'todo_2', isCompleted: true }])
await blink.db.todos.deleteMany({ where: { userId: user.id, isCompleted: "1" } })
```

## Boolean Handling (CRITICAL)

SQLite returns booleans as `"0"`/`"1"` strings, not `true`/`false`.

```typescript
// ✅ Correct
const completed = todos.filter(todo => Number(todo.isCompleted) > 0)

// Filter in queries
const done = await blink.db.todos.list({ where: { isCompleted: "1" } })
```

## TypeScript

```typescript
interface Todo {
  id: string        // MUST be string, never number
  title: string
  isCompleted: boolean  // Returned as "0"/"1" from SQLite
  userId: string
  createdAt: string
}

// Typed queries
const todos = await blink.db.table<Todo>('todos').list()
```

## Filtering Options

| Option | Type | Example |
|--------|------|---------|
| `where` | object | `{ userId: 'abc', status: 'active' }` |
| `orderBy` | object | `{ createdAt: 'desc' }` |
| `limit` | number | `20` |
| `offset` | number | `0` |
| `select` | array | `['id', 'title']` |

## Auth & RLS

REST CRUD is JWT-protected by default — initialize with auth for user-scoped data. RLS enforces per-user access server-side.

```typescript
const blink = createClient({
  projectId: process.env.NEXT_PUBLIC_BLINK_PROJECT_ID,
  publishableKey: process.env.NEXT_PUBLIC_BLINK_PUBLISHABLE_KEY,
  auth: { mode: 'managed' },
})
```

## Apps That Share a Data Space

A data space holds an app's database, users, files and backend. Apps in one workspace can share one, so a web app and its mobile app read the same rows and sign in the same accounts. Its id is the id of the app that created it.

- In the shared app's client (`createClient`, `EXPO_PUBLIC_BLINK_PROJECT_ID`), use the **data space's id and publishable key**, not the app's own. The app's own id reaches its own, empty data.
- `blink db`, the `blink_db_*`, `blink_storage_*`, `blink_rag_*` and `blink_realtime_*` tools take the app's id and resolve its data space. Direct calls to core.blink.new must use the data space id.
- Read the existing tables first (`blink_db_schema`) and never recreate them. Keep schema changes additive: add tables and columns, never drop, rename or change a column's type, because the other apps read them too.
- `blink data-space list` (`blink_data_space_list`) shows the data spaces in the workspace and the apps using each; `blink data-space use <app>` (`blink_data_space_connect`) connects an app. `create`, `rename` and `delete` work on a data space itself, and one made with `create` needs no app.

## Async Operations Warning

Never create a DB record before an async operation (AI, upload) completes — nullable fields or missing data will fail NOT NULL constraints. Create records only **after** you have all data.

<!-- BEGIN GENERATED: troubleshooting (bun scripts/agent-docs/sync-skill-docs.ts; do not edit by hand) -->
## Troubleshooting

Blink Cloud error bodies carry `code`, `hint`, `docs`, `retryable` and `request_id` beside the `error` text. Do what `hint` says first; fetch `docs` (markdown) for the full fix. Every code: https://blink.new/docs/errors.md

- **`DB_COLUMN_NOT_FOUND`** (HTTP 500, don't retry as is): Read the table columns with `PRAGMA table_info(<table>)` and use one of them. Do not add a column to match a guessed name. [Details](https://core.blink.new/errors/DB_COLUMN_NOT_FOUND.md)
- **`DB_COLUMN_EXISTS`** (HTTP 500, don't retry as is): If ALTER TABLE ADD COLUMN hit this, the column already exists: skip it, or check `PRAGMA table_info(<table>)` first. If CREATE TABLE listed a name twice, the table was not created: remove the duplicate. Retrying fails the same way. [Details](https://core.blink.new/errors/DB_COLUMN_EXISTS.md)
- **`DB_TABLE_NOT_FOUND`** (HTTP 500, don't retry as is): The table does not exist. List tables with `SELECT name FROM sqlite_master WHERE type='table'` and use a real name, or create it with your migration first. Retrying fails the same way. [Details](https://core.blink.new/errors/DB_TABLE_NOT_FOUND.md)
- **`DB_REST_TABLE_NOT_FOUND`** (HTTP 404, don't retry as is): This project's database has no table with that name. Check the name against your migration, or create the table first (`blink db exec <file.sql>`; `blink db list` lists tables). Retrying will not help. [Details](https://core.blink.new/errors/DB_REST_TABLE_NOT_FOUND.md)
- **`DB_NOT_NULL_VIOLATION`** (HTTP 400, don't retry as is): A column declared NOT NULL got no value; `details` names it as table.column. Send a value for it in every insert, or give the column a DEFAULT in the table migration. The same row fails the same way on retry. [Details](https://core.blink.new/errors/DB_NOT_NULL_VIOLATION.md)
- **`DB_TOO_MANY_RECORDS`** (HTTP 413, don't retry as is): Nothing was added. Send the records in parts of up to 1000, one request after the other: for (let i = 0; i < rows.length; i += 1000) await blink.db.<table>.createMany(rows.slice(i, i + 1000)). The same request fails the same way. [Details](https://core.blink.new/errors/DB_TOO_MANY_RECORDS.md)
- **`DB_FILTER_INVALID`** (HTTP 400, don't retry as is): A query filter could not be parsed; `error` says where. Write it as column=operator.value (eq, neq, gt, gte, lt, lte, like, ilike, in, is) and OR as or=(a.eq.1,b.gt.2). The same filter fails the same way. [Details](https://core.blink.new/errors/DB_FILTER_INVALID.md)
- **`DB_SIGN_IN_REQUIRED`** (HTTP 401, don't retry as is): This table is not public, so the call needs a signed-in user (sign them in with blink.auth first) or, from server code, the project secret key. Retrying will not help. Do not make the table public unless its rows are meant for everyone. [Details](https://core.blink.new/errors/DB_SIGN_IN_REQUIRED.md)
- **`MISSING_SQL`** (HTTP 400, don't retry as is): Send the statement as `sql` in the JSON body, or run `blink db query "<sql>"`. [Details](https://blink.new/api/v1/errors/MISSING_SQL.md)
- **`SQL_EXECUTION_ERROR`** (HTTP 400, don't retry as is): `error` is the SQLite message. For a missing table or column, read the schema first (`blink db query "PRAGMA table_info(<table>)"`, GET .../databases/schema) instead of guessing names. Same SQL fails the same way. [Details](https://blink.new/api/v1/errors/SQL_EXECUTION_ERROR.md)
- **`WRITE_SQL_IN_QUERY`** (HTTP 400, don't retry as is): This tool is read-only. In the Blink connector, send writes (INSERT, UPDATE, DELETE, DDL) with blink_db_execute. From the CLI, `blink db query "<sql>"` runs any statement and `blink db exec <file.sql>` runs a SQL file. [Details](https://blink.new/api/v1/errors/WRITE_SQL_IN_QUERY.md)
- **`DATABASE_NOT_FOUND`** (HTTP 404, don't retry as is): This project has no database. On a read, create it with POST /api/v1/projects/{id}/databases, then retry. On DELETE, check with GET .../databases: if there is none, the delete already has what it wanted, so do not create one. Retrying unchanged will not help. [Details](https://blink.new/api/v1/errors/DATABASE_NOT_FOUND.md)
- **`DATABASE_NOT_READY`** (HTTP 503, retry may help): The call is right. Wait `details.retry_after_sec` seconds (also in the `Retry-After` header), then send the same call again. Do not change the SQL. [Details](https://blink.new/api/v1/errors/DATABASE_NOT_READY.md)
- **`DATABASE_UNAVAILABLE`** (HTTP 503, retry may help): Blink could not reach or create this project database, so nothing ran and the SQL is safe to resend. Retry once after a few seconds; if it fails again, stop and report the request_id. Do not change the SQL. [Details](https://blink.new/api/v1/errors/DATABASE_UNAVAILABLE.md)
- **`DATABASE_PAUSED`** (HTTP 503, retry may help): Send the same SQL again after two seconds. Reads work all the time. It normally takes about a second and never more than two minutes. [Details](https://blink.new/api/v1/errors/DATABASE_PAUSED.md)
- **`DATABASE_EXISTS`** (HTTP 409, don't retry as is): This project already has a database. Read it with GET /api/v1/projects/{projectId}/databases or run SQL directly instead of creating it again. [Details](https://blink.new/api/v1/errors/DATABASE_EXISTS.md)
- **`INVALID_REGION`** (HTTP 400, don't retry as is): Pass "us" (US West, Oregon) or "eu" (EU / UK, Ireland) for the database region, or omit the field to use the project default. [Details](https://blink.new/api/v1/errors/INVALID_REGION.md)
- **`EU_REGION_REQUIRES_ELIGIBLE_PLAN`** (HTTP 403, don't retry as is): EU / UK (Ireland) database hosting requires an active Max or Team workspace plan. Upgrade or resume the workspace plan before provisioning this EU database. [Details](https://blink.new/api/v1/errors/EU_REGION_REQUIRES_ELIGIBLE_PLAN.md)
- **`DATABASE_REGION_CONFLICT`** (HTTP 409, don't retry as is): A project database region cannot be changed after it is set. Omit the region override or pass the region already configured on the project. [Details](https://blink.new/api/v1/errors/DATABASE_REGION_CONFLICT.md)
- **`DATABASE_REGION_MISMATCH`** (HTTP 409, don't retry as is): The database provider returned metadata that did not match the project hosting region, so Blink refused to bind it. Stop and report the request_id. [Details](https://blink.new/api/v1/errors/DATABASE_REGION_MISMATCH.md)
- **`INVALID_DATABASE_ENV`** (HTTP 400, don't retry as is): Pass `env` as `production` or `staging` (in the query string or `X-Blink-Database-Env` header), and make sure both match when sending both. Retrying unchanged will fail. [Details](https://blink.new/api/v1/errors/INVALID_DATABASE_ENV.md)
- **`STAGING_DATABASE_NOT_FOUND`** (HTTP 404, don't retry as is): This project has no staging database. Enable one on the project's Database page at https://developers.blink.new or in the app builder, which needs the Business plan (from $40 a month), Pro or Max, or omit `env=staging` to query production. Retrying unchanged will not help. [Details](https://blink.new/api/v1/errors/STAGING_DATABASE_NOT_FOUND.md)
- **`STAGING_DATABASE_NOT_READY`** (HTTP 409, don't retry as is): Check `staging.status` via GET /api/v1/projects/{id}/databases. If it is `creating`, wait a few seconds and check again; if `deleting` or `failed`, wait for deletion or re-create staging first. [Details](https://blink.new/api/v1/errors/STAGING_DATABASE_NOT_READY.md)
- **`ROUTER_CONFIG_ERROR`** (HTTP 500, don't retry as is): Blink cannot create databases on this server right now (a configuration problem on our side). Stop and report the request_id; retrying will not help. [Details](https://blink.new/api/v1/errors/ROUTER_CONFIG_ERROR.md)
<!-- END GENERATED: troubleshooting -->
