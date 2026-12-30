import { afterAll, beforeAll, describe, expect, it, mock } from 'bun:test'
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import * as os from 'node:os'
import path from 'node:path'
import type { z } from 'zod'

// Some tools save a login or a key: never into the home of whoever runs this.
const home = mkdtempSync(path.join(os.tmpdir(), 'blink-mcp-paths-'))
mock.module('node:os', () => ({ ...os, homedir: () => home }))
const { appRequest, forgetDataSpace } = await import('./lib/api')
const { allTools } = await import('./tools/index')

/** `..` as the id of a variable once led `blink_env_delete` to the route that deletes the project. Every tool is tried here, a new one too. */
const WRONG = ['..', '.', '', '../..', '../../OTHER', '..\\..', '%2e%2e', '.\t.', 'a/b', 'a\\b', 'a?b', 'a#b']
const realFetch = globalThis.fetch
const realKey = process.env.BLINK_API_KEY
/** What a tool saves goes here, and not into this repository. */
const folder = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'blink-mcp-paths-'))), realDir = process.env.BLINK_PROJECT_DIR
const sent: string[] = []
beforeAll(() => {
  process.env.BLINK_API_KEY = 'blnk_ak_test'
  process.env.BLINK_PROJECT_DIR = folder
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    sent.push(`${init.method ?? 'GET'} ${new URL(url).pathname}`)
    if (url.includes('only=id')) return Response.json({ dataSpaceId: new URL(url).pathname.split('/')[3] })
    return Response.json({ key: 'blnk_wt_test', auth: {}, policy: {} })
  }) as typeof fetch
})
afterAll(() => {
  globalThis.fetch = realFetch
  rmSync(home, { recursive: true, force: true })
  if (realKey === undefined) delete process.env.BLINK_API_KEY
  else process.env.BLINK_API_KEY = realKey
  if (realDir === undefined) delete process.env.BLINK_PROJECT_DIR
  else process.env.BLINK_PROJECT_DIR = realDir
  rmSync(folder, { recursive: true, force: true })
})

type Tool = { inputSchema: z.ZodObject<Record<string, z.ZodType>>; execute: (input: any) => Promise<unknown> }
/** Something the field takes; a text says which field it is, so it can be found in an address. */
function example(name: string, field: z.ZodType): unknown {
  const all = [`mark-${name}`, `dep-mark-${name}`, `mark-${name}@example.com`, `https://mark-${name}.example`, '2030-01-01T00:00:00Z', true, 1, 100, {}, [], [`mark-${name}`]]
  const options = (field as any).options ?? (field as any)._def?.innerType?.options ?? (field as any)._def?.innerType?._def?.innerType?.options ?? []
  return [...options, ...all].find((one) => field.safeParse(one).success)
}
async function requestsOf(tool: Tool, input: Record<string, unknown>): Promise<string[]> {
  for (const id of Object.values(input)) if (typeof id === 'string') forgetDataSpace(id)
  sent.length = 0
  await tool.execute(input).catch(() => {})
  return [...sent]
}

// Those that start something on this computer or wait for a while do not put ids into paths. The path is what blink_ai_request is asked for: ai.test.ts tries that one.
const tools = Object.entries(allTools as unknown as Record<string, Tool>).filter(([name]) => !['blink_guide', 'blink_needs_person_status', 'blink_ai_request'].includes(name))

describe('no id leads a tool to another address', () => {
  it.each(tools)('%s', async (toolName, tool) => {
    const shape = tool.inputSchema.shape
    const input = Object.fromEntries(Object.entries(shape).map(([name, field]) => [name, example(name, field)]))
    const usual = await requestsOf(tool, input)
    for (const [field, value] of Object.entries(input)) {
      if (typeof value !== 'string') continue
      // What it asks before, or beside, the address this text is in.
      const others = new Set(usual.filter((request) => !decodeURIComponent(request.slice(request.indexOf(' ') + 1)).includes(value)))
      if (others.size === new Set(usual).size) continue
      // An empty text in a field that can be left out is the same as leaving it out.
      const { [field]: _, ...rest } = input
      const without = new Set(shape[field].isOptional() ? await requestsOf(tool, rest) : [])
      for (const wrong of WRONG) {
        // The id of a model is maker/model.
        if (toolName === 'blink_ai_models' && wrong === 'a/b') continue
        const strange = (await requestsOf(tool, { ...input, [field]: wrong })).filter((request) => !others.has(request) && !(wrong === '' && without.has(request)))
        // A name a person chose may hold a slash and the like; then it stays one encoded part of the same address.
        const same = usual.map((request) => request.replace(encodeURIComponent(value), encodeURIComponent(wrong)))
        expect({ field, wrong, strange: strange.filter((request) => !(['name', 'table'].includes(field) && /[^.\s]/.test(wrong.replace(/%2e/g, '.')) && same.includes(request))) }).toEqual({ field, wrong, strange: [] })
      }
    }
  })
  it('finds ids in addresses at all', async () => {
    expect(await requestsOf(allTools.blink_queue_cancel as unknown as Tool, { projectId: 'p', taskId: 'task_1' })).toEqual(['DELETE /api/project/p/queue/tasks/task_1'])
  })
})

it('no tool that ran here saved anything in the home of whoever runs this', async () => {
  expect((await import('node:os')).homedir()).toBe(home)
})

it('a path put together by hand is held to it too, before the key is read', async () => {
  sent.length = 0
  for (const path of ['/api/projects/p/secrets/..', '/api/projects/p/secrets/', '//evil.example/x']) await expect(appRequest(path, { method: 'DELETE' })).rejects.toMatchObject({ code: 'BAD_ID' })
  expect(sent).toEqual([])
})

it('a change is not sent on to where a redirect points', async () => {
  const seen: string[] = []
  const server = Bun.serve({ port: 0, fetch: (req) => { const { pathname } = new URL(req.url); seen.push(`${req.method} ${pathname}`); return pathname === '/b' ? Response.json({}) : new Response(null, { status: 308, headers: { location: '/b' } }) } })
  const recorder = globalThis.fetch
  globalThis.fetch = ((url: string, init: RequestInit) => realFetch(url.replace(/^https:\/\/[^/]+/, server.url.origin), init)) as typeof fetch
  await expect(appRequest('/a', { method: 'DELETE' })).rejects.toThrow('nothing was changed')
  await appRequest('/a')
  globalThis.fetch = recorder
  server.stop(true)
  expect(seen).toEqual(['DELETE /a', 'GET /a', 'GET /b'])
})
