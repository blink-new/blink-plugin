import { createHash } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { z } from 'zod'
import { ApiError, appRequest, ToolRefusal } from '../lib/api.js'
import { confirmed, confirmInput } from '../lib/confirm.js'
import { PRO_PLANS } from '../lib/plans.js'
import { at } from '../shared/api-path.js'

// The staging database: a second one to try changes on. → blink.new /api/projects/[id]/database/staging

const projectId = z.string()
const databaseOf = (id: string) => at`/api/projects/${id}/database`
const stagingOf = (id: string) => `${databaseOf(id)}/staging`

interface Changes { tablesCreated: string[]; columnsAdded: { table: string; column: string }[]; indexesCreated: string[]; viewsCreated: string[]; triggersCreated: string[]; unsupportedChanges: { table: string; column?: string; name?: string; reason: string }[] }
interface Diff extends Changes { sql: string; statementCount: number; upToDate: boolean; compared_with: string; data_space_id: string }

/** A new project has no live database until something is put in it, so that is made first. */
async function create(id: string) {
  for (let tries = 0; ; tries++) {
    try { return await appRequest(stagingOf(id), { method: 'POST' }) } catch (error) {
      if (!(error instanceof ApiError && error.code === 'PRODUCTION_DB_NOT_READY') || tries >= 5) throw error
      if (tries === 0) await appRequest(at`/api/v1/projects/${id}/databases`, { method: 'POST', body: {} }).catch((e: unknown) => { if (!(e instanceof ApiError && e.code === 'DATABASE_EXISTS')) throw e })
      else await sleep(2_000)
    }
  }
}

const compare = (id: string) => appRequest(`${stagingOf(id)}/migration-sql`) as Promise<Diff>
/** Names exactly what was shown: this SQL for this live database. */
const compareId = ({ sql, compared_with }: Diff) => createHash('sha256').update(`${compared_with}\n${sql.replace(/^--.*$/gm, '')}`).digest('hex').slice(0, 16)
const shown = (diff: Diff) => ({
  up_to_date: diff.upToDate, ...(diff.statementCount && { compareId: compareId(diff), sql: diff.sql }), tables: diff.tablesCreated, columns: diff.columnsAdded.map((c) => `${c.table}.${c.column}`), indexes: diff.indexesCreated, views: diff.viewsCreated, triggers: diff.triggersCreated,
  ...(diff.unsupportedChanges.length && { not_in_the_script: diff.unsupportedChanges.map((c) => ({ what: c.column ? `${c.table}.${c.column}` : c.name ?? c.table, reason: c.reason })) }),
})

type Action = 'status' | 'create' | 'diff' | 'sync'
const ACTIONS: Record<Action, (id: string) => Promise<unknown>> = {
  status: (id) => appRequest(stagingOf(id)),
  create,
  diff: async (id) => shown(await compare(id)),
  sync: (id) => appRequest(`${stagingOf(id)}/sync-schema`, { method: 'POST' }),
}

async function apply(input: { projectId: string; compareId: string; confirm?: boolean }) {
  const diff = await compare(input.projectId)
  if (!diff.statementCount) return { status: diff.upToDate ? 'up_to_date' : 'only_by_hand', ...shown(diff) }
  if (compareId(diff) !== input.compareId) throw new ToolRefusal('STAGING_CHANGED', 'Staging or the live database has changed since that comparison. Nothing was changed.', 'Call blink_db_staging with action "diff", show the user what goes live now, and use its compareId.')
  confirmed('This changes the live database: it gets what the comparison shows, all of it or nothing.', input)
  const query = new URLSearchParams({ dbEnv: 'production', data_space: diff.data_space_id, compared_with: diff.compared_with })
  const done = await appRequest(`${databaseOf(input.projectId)}/import?${query}`, { method: 'POST', body: { sql: diff.sql } }) as { statementsExecuted: number }
  const { sql: _sql, compareId: _id, up_to_date: _even, ...what } = shown(diff) as Record<string, unknown>
  return { status: 'live', statements: done.statementsExecuted, ...what }
}

export const databaseStagingTools = {
  blink_db_staging: {
    description: `The staging database, a second one to try changes on (${PRO_PLANS}). create: the live tables, no rows; fine to call again. status. diff: what staging has that live has not, as SQL, with a compareId for blink_db_staging_apply. sync: bring new live tables and columns into staging; its rows stay. Then use env: "staging" on blink_db_query.`,
    inputSchema: z.strictObject({ projectId, action: z.enum(['status', 'create', 'diff', 'sync']) }),
    execute: async (input: { projectId: string; action: Action }) => ACTIONS[input.action](input.projectId),
  },
  blink_db_staging_apply: {
    description: 'Make the tables, columns, indexes, views and triggers that are new in staging live, as one change. Call blink_db_staging with action "diff" first, show the user, and pass its compareId. No rows go live.',
    inputSchema: z.strictObject({ projectId, compareId: z.string().describe('From the diff the user agreed to'), ...confirmInput }),
    execute: apply,
  },
  blink_db_staging_copy_rows: {
    description: 'Fill staging with a copy of the live rows, people’s data included. The rows in staging now are deleted; tables and columns that are not live yet stay. Leave out tables with personal data the user does not need.',
    inputSchema: z.strictObject({ projectId, leaveEmpty: z.array(z.string()).optional().describe('Tables to copy without their rows'), ...confirmInput }),
    execute: async (input: { projectId: string; leaveEmpty?: string[]; confirm?: boolean }) => {
      confirmed(`This copies every live row into staging${input.leaveEmpty?.length ? `, except those of ${input.leaveEmpty.join(', ')}` : ''}, with the accounts of the people who sign in, and deletes the rows staging has now.`, input)
      return appRequest(`${stagingOf(input.projectId)}/rows`, { method: 'POST', body: { leave_empty: input.leaveEmpty ?? [] } })
    },
  },
  blink_db_staging_delete: {
    description: 'Delete the staging database with everything in it. The live one stays.',
    inputSchema: z.strictObject({ projectId, ...confirmInput }),
    execute: async (input: { projectId: string; confirm?: boolean }) => {
      const { staging } = await appRequest(stagingOf(input.projectId)) as { staging: unknown }
      if (!staging) return { deleted: false, note: 'There is no staging database.' }
      confirmed('This deletes the staging database with every row, table and column in it that is not live yet. The live database stays.', input)
      await appRequest(stagingOf(input.projectId), { method: 'DELETE' })
      return { deleted: true }
    },
  },
}
