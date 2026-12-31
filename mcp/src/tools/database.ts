import { z } from 'zod'
import { ApiError, appRequest, ToolRefusal } from '../lib/api.js'
import { at } from '../shared/api-path.js'

// Uses the management API (blink.new/api/v1/projects/{id}/databases/sql) which accepts
// workspace API keys (blnk_ak_*). This avoids requiring a project secret key for DB queries.
// It refuses a request body over 1 MB.
const MAX_BODY_BYTES = 1024 * 1024

type DatabaseEnv = 'production' | 'staging'
const env = z.enum(['production', 'staging']).optional().describe('staging uses the staging database, a second one made with blink_db_staging. Default: production, the live database')

function dbRequest(projectId: string, sql: string, env?: DatabaseEnv) {
  if (Buffer.byteLength(JSON.stringify({ sql })) > MAX_BODY_BYTES) {
    throw new Error('This SQL is over 1 MB, the most one call takes. Nothing ran. Save it to a file and run `blink db exec <file.sql>`: the CLI (0.13 or newer) sends a large file in parts.')
  }
  return appRequest(at`/api/v1/projects/${projectId}/databases/sql` + (env === 'staging' ? '?env=staging' : ''), { body: { sql } })
}

export const databaseTools = {
  blink_db_query: {
    description: 'Run SQL against the project database (SQLite/libSQL): one statement or several, as one change. Up to 1 MB a call.',
    inputSchema: z.strictObject({
      projectId: z.string(),
      sql: z.string().describe('SQL query to execute'),
      env,
    }),
    execute: async (input: { projectId: string; sql: string; env?: DatabaseEnv }) =>
      dbRequest(input.projectId, input.sql, input.env),
  },
  blink_db_create: {
    description: 'Make the database of a project that has none. A project made in the console, the CLI or with blink_project_create has one. Safe to call again.',
    inputSchema: z.strictObject({ projectId: z.string(), region: z.enum(['us', 'eu']).optional().describe('Where it is, for good. eu needs a plan that has it. Default: as the project was made') }),
    execute: async ({ projectId, region }: { projectId: string; region?: string }) => {
      try {
        await appRequest(at`/api/v1/projects/${projectId}/databases`, { method: 'POST', body: region ? { region } : {} })
        return { projectId, created: true }
      } catch (error) {
        if (error instanceof ApiError && error.code === 'DATABASE_EXISTS') return { projectId, created: false, note: 'It has a database already.' }
        throw error
      }
    },
  },
  blink_db_schema: {
    description: 'Every table, or one, with its columns, types, defaults, primary and foreign keys, indexes, and in access who of the app’s users may read and write its rows',
    inputSchema: z.strictObject({ projectId: z.string(), table: z.string().optional().describe('Only this table'), env }),
    execute: async (input: { projectId: string; table?: string; env?: DatabaseEnv }) => {
      const reply = await appRequest(at`/api/v1/projects/${input.projectId}/databases/schema?details=1` + (input.env === 'staging' ? '&env=staging' : '')) as { details?: boolean; schema: { tables: { name: string }[]; views?: { name: string }[] } }
      const all = [...reply.schema.tables, ...(reply.schema.views ?? [])], tables = input.table === undefined ? all : all.filter((t) => t.name.toLowerCase() === input.table!.toLowerCase())
      if (input.table !== undefined && !tables.length) throw new ToolRefusal('TABLE_NOT_FOUND', `There is no table ${input.table} in this database.`, all.length ? `Tables: ${all.map((t) => t.name).join(', ')}` : 'It has no tables yet. Make one with blink_db_query and CREATE TABLE.')
      return { tables, ...(reply.details === false && { note: 'Indexes, foreign keys and access could not be read just now. Call the tool again.' }) }
    },
  },
}
