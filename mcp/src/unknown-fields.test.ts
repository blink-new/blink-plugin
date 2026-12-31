import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import path from 'node:path'
import { z } from 'zod'
import { allTools } from './tools/index'

interface Def { type: string; catchall?: { _zod: { def: Def } }; shape?: Record<string, z.ZodType>; innerType?: z.ZodType; element?: z.ZodType; valueType?: z.ZodType; options?: z.ZodType[]; in?: z.ZodType; out?: z.ZodType }
const defOf = (schema: z.ZodType) => (schema as unknown as { _zod: { def: Def } })._zod.def

/** Every object in an input that would drop a field it doesn't know, by where it is. */
function loose(schema: z.ZodType, at: string): string[] {
  const def = defOf(schema)
  const inside = [def.innerType, def.element, def.valueType, def.in, def.out, ...(def.options ?? [])].filter((one) => !!one)
  return [
    ...(def.type === 'object' && def.catchall?._zod.def.type !== 'never' ? [at] : []),
    ...Object.entries(def.shape ?? {}).flatMap(([name, field]) => loose(field, `${at}.${name}`)),
    ...inside.flatMap((one) => loose(one, at)),
  ]
}

it('every tool takes an object that is strict through and through: write z.strictObject, never z.object', () => {
  expect(Object.keys(allTools).length).toBeGreaterThan(250)
  expect(Object.entries(allTools).flatMap(([name, tool]) => (defOf(tool.inputSchema as z.ZodType).type === 'object' ? loose(tool.inputSchema as z.ZodType, name) : [`${name} takes no object`]))).toEqual([])
  expect(loose(z.strictObject({ rows: z.array(z.object({ a: z.string() })).optional() }), 'made_up')).toEqual(['made_up.rows'])
})

describe('the server', () => {
  let client: Client, asked = 0
  const blink = Bun.serve({ port: 0, fetch: () => { asked++; return Response.json({ projects: [], count: 0, total: 0 }) } })
  beforeAll(async () => {
    client = new Client({ name: 'test', version: '1' })
    await client.connect(new StdioClientTransport({ command: 'bun', args: [path.join(import.meta.dir, 'index.ts')], env: { PATH: process.env.PATH!, HOME: '/nowhere', BLINK_API_KEY: 'blnk_ak_test', BLINK_APP_URL: blink.url.origin, BLINK_APIS_URL: blink.url.origin } }))
  })
  afterAll(async () => { await client.close(); blink.stop(true) })
  const call = async (name: string, input: Record<string, unknown>) => (await client.callTool({ name, arguments: input })) as { isError?: boolean; content: { text: string }[] }

  it('refuses a field that a tool does not have, names those it has, and asks Blink for nothing', async () => {
    const reply = await call('blink_db_restore', { projectId: 'shop-a1b2c3d4', restoreID: 'rst-1', confirm: true })
    expect(reply.isError).toBe(true)
    expect(reply.content[0].text).toMatch(/Nothing was done\. The fields are projectId, at, .*restoreId.*, and none is called "restoreID"/)
    expect((await call('blink_whoami', { verbose: true })).content[0].text).toContain('Nothing was done. It takes no fields, so none called "verbose"')
    expect(asked).toBe(0)
  })

  it('refuses one inside a list too, and says where', async () => {
    const reply = await call('blink_ai_batch_create', { model: 'openai/gpt-6-luna', requests: [{ custom_id: 'a', body: {}, url: '/x' }] })
    expect(reply.content[0].text).toMatch(/The fields are custom_id, body, and none is called "url" at requests\[0\]/)
  })

  it('runs a call without any fields, and tells clients that nothing else is taken', async () => {
    expect((await call('blink_project_list', {})).isError).toBeUndefined()
    const { tools } = await client.listTools()
    expect(tools.filter((tool) => tool.inputSchema.additionalProperties !== false).map((tool) => tool.name)).toEqual([])
    expect(tools.length).toBe(Object.keys(allTools).length)
  })
})
