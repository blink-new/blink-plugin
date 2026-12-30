/** A change to a table against a fake Blink: only what was said is sent, and a yes is for what the user was told. */
import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { databaseTableTools } from './database-tables'

const realFetch = globalThis.fetch, realKey = process.env.BLINK_API_KEY
let sent: { path: string; body: Record<string, unknown> }[] = [], rows = 3
beforeEach(() => {
  sent = []; rows = 3; process.env.BLINK_API_KEY = 'blnk_ak_test'
  globalThis.fetch = (async (address: string, init: RequestInit = {}) => {
    const { pathname, search } = new URL(address), body = JSON.parse(String(init.body))
    sent.push({ path: pathname + search, body })
    return Response.json({ success: true, table: 'notes', changed: !body.dry_run, loses: body.change === 'delete' ? rows : 0, notes: [`Its ${rows} rows go with it.`], version: 7 })
  }) as typeof fetch
})
afterEach(() => { globalThis.fetch = realFetch; if (realKey === undefined) delete process.env.BLINK_API_KEY; else process.env.BLINK_API_KEY = realKey })
const { execute, inputSchema } = databaseTableTools.blink_db_table_change
const change = (input: object) => execute(inputSchema.parse({ projectId: 'shop-a1b2c3d4', table: 'notes', ...input }))

describe('blink_db_table_change', () => {
  it('sends just what was said, to the database that was named', async () => {
    await change({ change: 'change_column', column: 'body', to: 'text', required: false, default: null, env: 'staging' })
    await change({ change: 'rename', to: 'memos', dryRun: true })
    expect(sent).toEqual([
      { path: '/api/projects/shop-a1b2c3d4/database/tables/notes?dbEnv=staging', body: { change: 'change_column', column: 'body', to: 'text', required: false, default: null } },
      { path: '/api/projects/shop-a1b2c3d4/database/tables/notes', body: { change: 'rename', to: 'memos', dry_run: true } },
    ])
  })

  it('deletes after a yes to the number of rows the user was told, on the table as it is', async () => {
    await expect(change({ change: 'delete' })).rejects.toMatchObject({ code: 'CONFIRMATION_NEEDED', hint: expect.stringContaining('acceptLoss: 3') })
    await expect(change({ change: 'delete', confirm: true })).rejects.toThrow('Its 3 rows go with it.')
    rows = 5
    await expect(change({ change: 'delete', confirm: true, acceptLoss: 3 })).rejects.toThrow('Its 5 rows go with it.')
    expect(sent.every(({ body }) => body.dry_run)).toBe(true)
    expect(await change({ change: 'delete', confirm: true, acceptLoss: 5 })).toMatchObject({ changed: true })
    expect(sent.at(-1)!.body).toEqual({ change: 'delete', accept_loss: 5, version: 7 })
  })

  it('an index goes after a yes; no row is lost', async () => {
    await expect(change({ change: 'delete_index', index: 'idx' })).rejects.toThrow('This deletes idx.')
    await change({ change: 'delete_index', index: 'idx', confirm: true })
    expect(sent.at(-1)!.body).toEqual({ change: 'delete_index', index: 'idx', accept_loss: 0, version: 7 })
  })
})
