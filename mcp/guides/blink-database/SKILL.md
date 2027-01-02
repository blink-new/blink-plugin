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
blink db query "CREATE TABLE todos (id TEXT PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(16)))), title TEXT NOT NULL, user_id TEXT, is_completed INTEGER DEFAULT 0, created_at TEXT DEFAULT (datetime('now')))"

# Every table with its columns, keys, indexes and who may read and write its rows
blink db schema
blink db schema todos --json

# Run any SQL
blink db query "SELECT * FROM todos LIMIT 10"

# Run a SQL file
blink db exec schema.sql
```

**Large files.** A file up to about 1 MB runs as one change: if a statement fails, nothing is saved. `blink db exec` sends a larger one in parts, and each part is one change. If one fails, the parts before it are saved, and the error gives the command to go on with (`--from-statement <n>`). Don't run the whole file again: that adds the saved rows twice.

## Changing a table

These commands look before they change anything, and say what is in the way: rows a new type doesn't fit, a view that would break, a rule that goes by the column. A renamed table keeps its rule, which `ALTER TABLE` does not see to.

```bash
blink db table rename notes memos
blink db column add notes done --type boolean --required --default false
blink db column change orders total --type real --rename amount
blink db index add orders user_id created_at        # the order counts
blink db column delete notes draft --dry-run        # how many rows lose something
blink db table delete old_logs --yes                # only after the user agreed to what goes
```

`--type` is `text`, `integer`, `real`, `boolean` or `time`. All take `--env staging`, `--dry-run` and `--json`. A table with more than 50,000 rows is not rewritten by them, because the app could not save anything meanwhile.

## Staging Database

Try a schema change on a second database before the live one. It needs the Business plan (from $40 a month), Pro or Max.

```bash
blink db staging create                        # your tables, no rows; fine to run again
blink db exec migration.sql --env staging      # try the change
blink db query "SELECT count(*) FROM todos" --env staging
blink db staging diff                          # what staging has that live has not, as SQL; --json has upToDate
blink db staging apply                         # make it live: shows it and asks; ask the user before you pass --yes
blink db staging sync                          # after a change of the live tables: bring them into staging
```

`apply` adds tables, columns, indexes, views and triggers, all of them or none. It never carries rows, and never removes or retypes a column: such a change is listed under "Not in the script" (`unsupportedChanges`), and you write that SQL.

**Without `--env staging`, `query` and `exec` change the live database.** To try with real rows, `blink db copy-to-staging` fills staging with them. They hold people's data, so ask the user first, and leave tables out with `--leave-empty customers,messages`.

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
- **All rules as one file:** `blink security get --json > policy.json`, edit the `policy` in it, `blink security apply policy.json --dry-run` shows what would change, and without `--dry-run` it asks and saves. The file is the whole policy: a table's rule that is not in it is taken away. A field Blink does not know is refused by its name, and nothing is saved.
- MCP: `blink_security_get`, `blink_security_set`, `blink_security_table`.

**Check a rule** as a stranger and as two people before you say it holds: a client with only the publishable key must be refused (`DB_SIGN_IN_REQUIRED`) or read only what is public, and Bo must not change Ana's row. `blink skills get auth` says how to make test people.

## Backups

**Show a restore before you do it.** As an agent you get each table's rows now and after, who and what else changes, exit code 10 and `error.next`: the command that restores exactly what was shown. Show it to the user, and run it once they agree.

```bash
blink db export --out backup.db              # the whole database as one SQLite file
blink db restore --at 2h                     # what going back two hours would change, table by table; changes nothing yet
blink db restore --undo                      # the same for going back to what the last restore replaced
blink db export --table orders               # one table as orders.csv; --format json for JSON
blink db import orders.csv --check           # which column goes where, and which values don't fit
blink db import orders.csv                   # add the rows to the table orders; nothing is ever replaced
```

`restore` replaces the live rows: ask the user before you pass `--yes`. Files, settings and code too: `blink project export`.

## Several apps on one database

Apps in one workspace can share a **data space**: database, users, files and backend. To make a second app on the data of this one, or before you touch the tables of an app that shares them: `blink skills get database --ref data-spaces`.

## When a write is refused

The error says why (`@blinkdotnew/sdk` 3.1.0 on). A row that breaks a `CHECK` or has no value for a required column throws `BlinkConstraintError`: status 400, `error.code` is `DB_CHECK_VIOLATION` or `DB_NOT_NULL_VIOLATION`, and the message names the rule. A table that is closed to this person throws `BlinkPermissionError` (403). A duplicate is `error.status === 409`. Import the classes from the SDK, tell the person what to change in words of your own, and don't send the same row again.

## Async Operations Warning

Never create a DB record before an async operation (AI, upload) completes — nullable fields or missing data will fail NOT NULL constraints. Create records only **after** you have all data.
