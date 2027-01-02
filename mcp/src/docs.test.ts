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

it('the installed page loads the guides in this repository: that version, and from no web address', () => {
  const page = read('skills/blink/SKILL.md').split('\n---\n')[1]
  expect([...new Set([...page.matchAll(/@blinkdotnew\/cli@([\w.-]+)/g)].map((m) => m[1]))]).toEqual([JSON.parse(read('mcp/guides/source.json')).version])
  expect(page).not.toMatch(/https?:/)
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

it("no tool sends a person to the app builder's settings", () => {
  const { stdout } = Bun.spawnSync(['git', 'grep', '-lE', 'blink\\.new/settings|Go to blink\\.new|Dashboard', '--', 'mcp/src', ':!*.test.ts'], { cwd: root })
  expect(stdout.toString().trim()).toBe('')
})

it('one file of the server knows the address of Blink Cloud: anything else takes CONSOLE_URL', () => {
  const { stdout } = Bun.spawnSync(['git', 'grep', '-nE', '(cloud|developers?)\\.blink\\.new', '--', 'mcp/src', ':!*.test.ts', ':!mcp/src/lib/console.ts'], { cwd: root })
  expect(stdout.toString()).toBe('')
})

it('no text sends anybody to a page of blink.new', () => {
  // Addresses of machines stay there: its API, /mcp, .well-known and the redirect address of a sign-in.
  const { stdout } = Bun.spawnSync(['git', 'grep', '-nE', '[^.]blink\\.new/(w/|u/|pricing|support|settings|activate|docs)', '--', '.', ':!mcp/guides', ':!*.test.ts'], { cwd: root })
  expect(stdout.toString()).toBe('')
})

it('nothing here names its old address, but the test of old links', () => {
  // mcp/guides is the copy of a released CLI, and follows with the next one: the CLI's repository has this test for its source.
  const { stdout } = Bun.spawnSync(['git', 'grep', '-nE', 'developers?\\.blink\\.new', '--', '.', ':!mcp/guides', ':!mcp/src/lib/console.ts', ':!mcp/src/docs.test.ts', ':!mcp/src/api-keys.test.ts'], { cwd: root })
  expect(stdout.toString()).toBe('')
})

/** Whose services Blink runs on is nobody's business but ours, and changes. The CLI has the same test for the guides and its help. */
const VENDORS = /turso|libsql|cloudflare|workers for platforms|\bcf workers?\b|vercel|\baws\b|amazon|cloudfront|\blambda\b|\bs3\b|\be2b\b|blinkvm|railway|fly\.io|upstash|twilio|composio|opensrs|firebase|firestore/i

it('nothing in this repository names the vendors that Blink runs on', () => {
  const files = Bun.spawnSync(['git', 'ls-files', '--', '.', ':!*.test.ts', ':!mcp/guides', ':!*package-lock.json', ':!assets'], { cwd: root }).stdout.toString().trim().split('\n')
  expect(files.length).toBeGreaterThan(50)
  const named = files.flatMap((file) => read(file)
    .replace(/composio_\w*/g, '') // the name of a service in a request
    .replace(/GoDaddy(?:,| or) Cloudflare/g, '') // who runs the customer's DNS
    .replace(/x-vercel-mitigated/g, '')
    .replace(/## Why Blink\n[\s\S]*?\n## /g, '') // the comparison with other clouds
    .split('\n').filter((line) => VENDORS.test(line)).map((line) => `${file}: ${line.trim().slice(0, 160)}`))
  expect(named).toEqual([])
})
