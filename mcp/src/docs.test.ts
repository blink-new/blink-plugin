import { describe, expect, it } from 'bun:test'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { allTools } from './tools/index'

// The docs name tools and give counts. The code has the last word, so a new tool fails here until they are changed.
const root = path.join(import.meta.dir, '../..')
const read = (file: string) => readFileSync(path.join(root, file), 'utf8')
const tools = Object.keys(allTools)
const skills = readdirSync(path.join(root, 'skills'))
const categories = readdirSync(path.join(root, 'mcp/src/tools')).filter((f) => f !== 'index.ts' && read(`mcp/src/tools/${f}`).includes('  blink_'))
const pages = ['README.md', 'mcp/README.md', 'AGENTS.md', ...skills.map((s) => `skills/${s}/SKILL.md`), ...readdirSync(path.join(root, 'agents')).map((f) => `agents/${f}`)]

const counts = (text: string, pattern: RegExp) => [...text.matchAll(pattern)].map((m) => Number(m[1]))

describe('counts in the docs', () => {
  it.each(['README.md', 'mcp/README.md', 'AGENTS.md'])('%s says how many tools there are', (file) => {
    const said = counts(read(file), /(?:Tools \(|\b)(\d+)\+?(?:\)| (?:MCP )?tools\b)/g).filter((n) => n > categories.length)
    expect(said.length).toBeGreaterThan(0)
    expect(new Set(said)).toEqual(new Set([tools.length]))
  })

  it.each(['README.md', 'AGENTS.md'])('%s says how many skills and tool categories there are', (file) => {
    expect(new Set(counts(read(file), /Skills \((\d+)\)|\b(\d+) SKILL\.md files/g).filter(Boolean))).toEqual(new Set([skills.length]))
    expect(new Set(counts(read(file), /\b(\d+) (?:tool )?categories/g))).toEqual(new Set([categories.length]))
  })
})

describe('names in the docs', () => {
  it('mcp/README.md lists every tool', () => {
    expect([...new Set(read('mcp/README.md').match(/blink_[a-z_]+/g))].sort()).toEqual([...tools].sort())
  })

  it.each(pages)('%s names no tool that does not exist', (file) => {
    const named = [...read(file).matchAll(/`(blink_[a-z_]+)`/g)].map((m) => m[1])
    expect(named.filter((name) => !tools.includes(name))).toEqual([])
  })
})

it('the server reports the version that is published', () => {
  expect(read('mcp/src/index.ts')).toContain(`version: '${JSON.parse(read('mcp/package.json')).version}'`)
})

it('every npx command of the CLI names a version: without one npx runs whatever CLI is installed', () => {
  const { stdout, exitCode } = Bun.spawnSync(['git', 'grep', '-nE', 'npx( -[a-z-]+)* @blinkdotnew/cli([^@a-z0-9/-]|$)', '--', '.', ':!*.test.ts'], { cwd: root })
  expect(stdout.toString()).toBe('')
  expect(exitCode).toBe(1) // 1 is "searched, nothing found"
})

it('nothing says "Pro or higher": Business has all of it for less', () => {
  const { stdout } = Bun.spawnSync(['git', 'grep', '-nE', 'Pro (plan )?or (higher|above)', '--', '.', ':!*.test.ts'], { cwd: root })
  // The errors auto-engineer writes into each skill follow once its own words are live.
  expect(stdout.toString().split('\n').filter((line) => line && !/https:\/\/[a-z.]+\/(api\/v1\/)?errors\//.test(line))).toEqual([])
})

it('there is one address for API keys', () => {
  const { stdout, exitCode } = Bun.spawnSync(['git', 'grep', '-nE', 'settings\\?tab=api-keys', '--', '.', ':!*.test.ts'], { cwd: root })
  expect(stdout.toString()).toBe('')
  expect(exitCode).toBe(1)
})

it("no tool sends a person to the app builder's settings for what the console can do", () => {
  const { stdout } = Bun.spawnSync(['git', 'grep', '-lE', 'blink\\.new/settings|Go to blink\\.new|Dashboard', '--', 'mcp/src', ':!*.test.ts'], { cwd: root })
  // Connectors the console doesn't list, and buying a domain. Everything else has a page on developers.blink.new.
  expect(stdout.toString().trim().split('\n')).toEqual(['mcp/src/tools/connectors.ts', 'mcp/src/tools/domains.ts'])
})
