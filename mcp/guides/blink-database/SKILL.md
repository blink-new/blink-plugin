---
name: blink-database
description: Database CRUD with automatic camelCase conversion. Create, list, update, delete, upsert, count, exists. Raw SQL via CLI. Boolean handling for SQLite.
metadata:
  short: "Tables, queries, migrations, backups"
  commands: "db data-space"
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

## Who can read and change rows

An app talks to the database directly, so a rule on each table keeps one person's rows from another. Blink checks it on the server, on every request. **In a new project people must sign in, and each reads and changes only the rows with their own ID in `user_id`.** For that you do nothing, but the table needs the column.

```bash
blink security get --json                                          # the rules now
blink security table posts --read public --write owner             # everybody reads, the author changes
blink security table list_items --read signed_in --write signed_in # one list for everybody with an account
blink security table messages --read deny --write public_insert    # a contact form
blink security table posts --read default --write default          # takes the rule away
```

| Rule | Read | Write |
|---|---|---|
| `owner` | only their own rows | they add rows, which get their ID, and change only their own |
| `signed_in` | everybody signed in reads every row | everybody signed in adds, changes and deletes every row |
| `public` | anyone, without signing in | (not for writing) |
| `public_insert` | (not for reading) | anyone adds a row, nobody changes one |
| `membership` | the rows of their own group | the same; `blink security table --help` has its options |
| `deny` | nobody but your server | nobody but your server |

- Name only the tables you mean: every other rule stays. A change is in force within a minute or so, at the latest after five.
- `owner` looks at one column in the whole project, `user_id`. `blink security rls owner --owner-field author_id` changes it for every table, so give a new table a `user_id` instead.
- Code with the secret key is your server: no rule stops it. Filter by the caller yourself.
- MCP: `blink_security_get`, `blink_security_set`.

**Check a rule** as a stranger and as two people before you say it holds: a client with only the publishable key must be refused (`DB_SIGN_IN_REQUIRED`) or read only what is public, and Bo must not change Ana's row. `blink skills get auth` says how to make test people.

## Backups

```bash
blink db export --out backup.db              # the whole database as one SQLite file
blink db restore --at 2h --yes               # the database as it was two hours ago
blink db restore --undo --yes                # back to what the restore replaced
```

`restore` replaces the live rows: ask the user before you pass `--yes`.

## Several apps on one database

Apps in one workspace can share a **data space**: database, users, files and backend. To make a second app on the data of this one, or before you touch the tables of an app that shares them: `blink skills get database --ref data-spaces`.

## Async Operations Warning

Never create a DB record before an async operation (AI, upload) completes — nullable fields or missing data will fail NOT NULL constraints. Create records only **after** you have all data.
