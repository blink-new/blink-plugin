import { z } from 'zod'
import { appRequest, ToolRefusal } from '../lib/api.js'
import { at, FreeName } from '../shared/api-path.js'

// Changes to a table by the console's checks. → blink.new /api/projects/[id]/database/tables/[table]

const CHANGES = ['rename', 'delete', 'add_column', 'change_column', 'delete_column', 'add_index', 'delete_index'] as const
interface Input {
  projectId: string; table: string; change: (typeof CHANGES)[number]; to?: string; column?: string; columns?: string[]; index?: string
  type?: string; required?: boolean; unique?: boolean; default?: string | number | boolean | null; env?: 'production' | 'staging'; dryRun?: boolean; acceptLoss?: number; confirm?: boolean
}
interface Answer { table: string; changed: boolean; loses: number; notes: string[]; version: number }

async function changeTable({ projectId, table, env, dryRun, acceptLoss, confirm, ...change }: Input): Promise<unknown> {
  const send = (more: object) => appRequest(at`/api/projects/${projectId}/database/tables/${new FreeName(table)}` + (env === 'staging' ? '?dbEnv=staging' : ''), { body: { ...change, ...more } }) as Promise<Answer>
  if (dryRun) return send({ dry_run: true })
  if (!change.change.startsWith('delete')) return send({})
  const plan = await send({ dry_run: true }), what = change.column ?? change.index ?? table
  // The yes was for what the user was told, so more rows by now are asked for again.
  if (!confirm || plan.loses > (acceptLoss ?? 0)) {
    throw new ToolRefusal('CONFIRMATION_NEEDED', `This deletes ${what}. ${plan.notes.join(' ')} Nothing was changed.`, `Tell the user what would be lost and ask. If they agree, call this tool again with the same input, confirm: true${plan.loses ? ` and acceptLoss: ${plan.loses}` : ''}.`)
  }
  return send({ accept_loss: plan.loses, version: plan.version })
}

export const databaseTableTools = {
  blink_db_table_change: {
    description: 'Change a table with checks that plain SQL does not make: rename or delete it (its access rule goes along), add, change or delete a column, add or delete an index. Rows that would not fit, and views or rules that would break, are named and nothing is changed. To make a new table use blink_db_query.',
    inputSchema: z.strictObject({
      projectId: z.string(), table: z.string(), change: z.enum(CHANGES),
      to: z.string().optional().describe('rename: the new name. change_column: the column’s new name'),
      column: z.string().optional().describe('add_column, change_column, delete_column'),
      columns: z.array(z.string()).optional().describe('add_index: its columns. The first can be searched alone, the others only together with it'),
      index: z.string().optional().describe('delete_index: its name, from blink_db_schema'),
      type: z.enum(['text', 'integer', 'real', 'boolean', 'time']).optional(),
      required: z.boolean().optional(), unique: z.boolean().optional(),
      default: z.union([z.string(), z.number(), z.boolean(), z.null()]).optional().describe('What a row gets when nothing is said. now for a time, null for none'),
      env: z.enum(['production', 'staging']).optional().describe('Default: production, the live database'),
      dryRun: z.boolean().optional().describe('true: only say what would happen'),
      confirm: z.boolean().optional().describe('For a delete. true only after the user agreed to what would be lost'),
      acceptLoss: z.number().int().optional().describe('For a delete: the number of rows the user agreed to, as the first answer gave it'),
    }),
    execute: changeTable,
  },
}
