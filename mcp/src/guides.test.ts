import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { frontmatterOf, guideFor, guides } from './lib/guides'
import { allTools } from './tools/index'

// The real server in its own process, asked over stdio as a client asks it.
let server: ReturnType<typeof start>
const start = () => Bun.spawn(['bun', path.join(import.meta.dir, 'index.ts')], { stdin: 'pipe', stdout: 'pipe', stderr: 'ignore' })
let id = 0
let lines: ReadableStreamDefaultReader<string>
let rest = ''
async function ask(method: string, params: object = {}): Promise<any> {
  server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params })}\n`)
  server.stdin.flush()
  while (!rest.includes('\n')) rest += (await lines.read()).value ?? ''
  const end = rest.indexOf('\n')
  const answer = JSON.parse(rest.slice(0, end))
  rest = rest.slice(end + 1)
  return answer
}
let hello: any
beforeAll(async () => {
  server = start()
  lines = server.stdout.pipeThrough(new TextDecoderStream() as any).getReader() as any
  hello = await ask('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'test', version: '1' } })
  server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`)
})
afterAll(() => server.kill())

describe('an agent that has only this server', () => {
  it('is told about the guides when it connects, in few words', () => {
    expect(hello.result.instructions).toContain('blink_guide')
    expect(hello.result.instructions).toContain('database')
    expect(hello.result.instructions.length).toBeLessThan(900)
  })

  it('reads the start guide, a topic and a reference with the tool, as text and not as JSON', async () => {
    const read = async (args: object) => (await ask('tools/call', { name: 'blink_guide', arguments: args })).result
    expect((await read({})).content[0].text).toContain('# Blink Cloud')
    const database = (await read({ topic: 'database' })).content[0].text
    expect(database).toContain('blink_db_query')
    expect(database).not.toContain('\\n')
    expect((await read({ topic: 'db' })).content[0].text).toBe(database)
    expect((await read({ topic: 'database', ref: 'data-spaces' })).content[0].text).toStartWith('# Apps that share')
    expect(await read({ topic: 'payments' })).toMatchObject({ isError: true, content: [{ text: expect.stringContaining('Topics: blink, ai') }] })
  })

  it('and every guide names only tools that exist here', () => {
    for (const guide of guides()) for (const { uri, text } of guide.files) {
      const unknown = (text.match(/\bblink_[a-z]+(?:_[a-z]+)*\b(?!\*)/g) ?? []).filter((name) => !(name in allTools))
      expect([uri, unknown]).toEqual([uri, []])
    }
  })
})

describe('the skills extension (SEP-2640)', () => {
  it('is declared, with resources', () => {
    expect(hello.result.capabilities).toMatchObject({ resources: {}, extensions: { 'io.modelcontextprotocol/skills': {} } })
  })

  it('lists each guide with its whole frontmatter, and each file with the digest and size of what resources/read gives', async () => {
    const { result } = await ask('skills/list')
    expect(result.resultType).toBe('complete')
    expect(result.skills.map((s: any) => s.frontmatter.name).sort()).toEqual(guides().map((g) => g.name).sort())
    for (const skill of result.skills) {
      expect(skill.uri).toBe(`skill://${skill.frontmatter.name}/SKILL.md`)
      expect(skill.resources[0].uri).toBe(skill.uri)
      for (const { uri, digest, size } of skill.resources) {
        const [content] = (await ask('resources/read', { uri })).result.contents
        expect(content.mimeType).toBe('text/markdown')
        expect([Buffer.byteLength(content.text), `sha256:${createHash('sha256').update(content.text).digest('hex')}`]).toEqual([size, digest])
        if (uri === skill.uri) expect(frontmatterOf(content.text)).toEqual(skill.frontmatter)
      }
    }
  })

  it('gives one entry by address, and refuses what is no skill with -32602', async () => {
    const { result } = await ask('skills/get', { uri: 'skill://blink-database/SKILL.md' })
    expect(result.skill.resources.map((r: any) => r.uri)).toEqual(['skill://blink-database/SKILL.md', 'skill://blink-database/references/data-spaces.md'])
    expect((await ask('skills/get', { uri: 'skill://blink-database/references/data-spaces.md' })).error.code).toBe(-32602)
  })

  it('reads the frontmatter whole, with nothing left in quotes', () => {
    expect(frontmatterOf('---\nname: a\ndescription: b\nmetadata:\n  short: "c d"\n  commands: "e f"\n---\n\nname: no\n')).toEqual({ name: 'a', description: 'b', metadata: { short: 'c d', commands: 'e f' } })
    expect(guideFor()).not.toContain('\n---\nname')
  })
})
