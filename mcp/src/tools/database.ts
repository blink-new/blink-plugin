import { z } from 'zod'
import { appRequest } from '../lib/api.js'
import { at } from '../shared/api-path.js'

// Uses the management API (blink.new/api/v1/projects/{id}/databases/sql) which accepts
// workspace API keys (blnk_ak_*). This avoids requiring a project secret key for DB queries.
// It refuses a request body over 1 MB.
const MAX_BODY_BYTES = 1024 * 1024

type DatabaseEnv = 'production' | 'staging'
const env = z.enum(['production', 'staging']).optional().describe('staging uses the staging database, a separate copy made on the Database page of the console. Default: production, the live database')

function dbRequest(projectId: string, sql: string, env?: DatabaseEnv) {
  if (Buffer.byteLength(JSON.stringify({ sql })) > MAX_BODY_BYTES) {
    throw new Error('This SQL is over 1 MB, the most one call takes. Nothing ran. Save it to a file and run `blink db exec <file.sql>`: the CLI (0.13 or newer) sends a large file in parts.')
  }
  return appRequest(at`/api/v1/projects/${projectId}/databases/sql` + (env === 'staging' ? '?env=staging' : ''), { body: { sql } })
}

export const databaseTools = {
  blink_db_query: {
    description: 'Run SQL against the project database (SQLite/libSQL): one statement or several, as one change. Up to 1 MB a call.',
    inputSchema: z.object({
      projectId: z.string(),
      sql: z.string().describe('SQL query to execute'),
      env,
    }),
    execute: async (input: { projectId: string; sql: string; env?: DatabaseEnv }) =>
      dbRequest(input.projectId, input.sql, input.env),
  },
  blink_db_schema: {
    description: "List all tables in the project database. To inspect columns for a specific table, use blink_db_query with: PRAGMA table_info('tablename')",
    inputSchema: z.object({ projectId: z.string(), env }),
    execute: async (input: { projectId: string; env?: DatabaseEnv }) =>
      dbRequest(input.projectId, "SELECT name, sql FROM sqlite_master WHERE type='table' ORDER BY name", input.env),
  },
}
