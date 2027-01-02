#!/usr/bin/env node
/**
 * Copies the guides for coding agents out of the published @blinkdotnew/cli into mcp/guides, so the MCP server gives the same
 * text as `blink skills get`. Their one source is packages/cli/guides in blink-sdk; nobody edits the copy. In skills/blink, the page that is
 * installed from here, it writes the head (name, description) of the CLI's page and the version of the guides that the page loads.
 *   node scripts/sync-guides.mjs                    from npm, latest
 *   node scripts/sync-guides.mjs --check            exit 1 if the copy differs from the CLI version it names
 *   node scripts/sync-guides.mjs --check --latest   ... or from the newest CLI on npm
 *   node scripts/sync-guides.mjs --from <folder>    from an unpacked package or a checkout of packages/cli
 */
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = fileURLToPath(new URL('../mcp/guides/', import.meta.url))
const SOURCE = join(HERE, 'source.json')
const SKILL = fileURLToPath(new URL('../skills/blink/SKILL.md', import.meta.url))
const args = process.argv.slice(2)
const check = args.includes('--check')

/** Downloaded and unpacked, never installed: nothing of it runs. */
function unpack(version, into) {
  const file = execFileSync('npm', ['pack', `@blinkdotnew/cli@${version}`, '--silent', '--pack-destination', into], { encoding: 'utf8' }).trim().split('\n').pop()
  execFileSync('tar', ['xzf', join(into, file), '-C', into])
  return join(into, 'package')
}

const filesIn = (root) => (existsSync(root) ? readdirSync(root, { recursive: true, withFileTypes: true }) : [])
  .filter((f) => f.isFile()).map((f) => relative(root, join(f.parentPath, f.name))).filter((f) => f.endsWith('.md')).sort()
const sameFiles = (a, b) => JSON.stringify(filesIn(a)) === JSON.stringify(filesIn(b)) && filesIn(a).every((f) => readFileSync(join(a, f), 'utf8') === readFileSync(join(b, f), 'utf8'))

/** An installed page loads the guides of one version, the one in this repository, not whatever is newest on the day it is read. */
const headOf = (page) => page.slice(0, page.indexOf('\n---\n') + 5)
function skillPage(cliPage, version) {
  const here = readFileSync(SKILL, 'utf8')
  return headOf(cliPage) + here.slice(headOf(here).length).replace(/(@blinkdotnew\/cli@)[\w.-]+/g, `$1${version}`)
}

/** An agent updates a plugin only when its version is a new one, so a new page needs one. */
function bumpPlugin() {
  for (const agent of ['claude', 'codex', 'cursor']) {
    const file = fileURLToPath(new URL(`../.${agent}-plugin/plugin.json`, import.meta.url))
    writeFileSync(file, readFileSync(file, 'utf8').replace(/("version": "\d+\.\d+\.)(\d+)"/, (_, head, patch) => `${head}${Number(patch) + 1}"`))
  }
}

const tmp = mkdtempSync(join(tmpdir(), 'blink-guides-'))
try {
  const from = args.includes('--from') ? args[args.indexOf('--from') + 1] : unpack(check && !args.includes('--latest') ? JSON.parse(readFileSync(SOURCE, 'utf8')).version : 'latest', tmp)
  const { version } = JSON.parse(readFileSync(join(from, 'package.json'), 'utf8'))
  const guides = join(from, 'guides'), page = skillPage(readFileSync(join(from, 'skill/SKILL.md'), 'utf8'), version)
  if (!filesIn(guides).length) {
    console.log(`@blinkdotnew/cli@${version} has no guides yet; nothing to compare with.`)
  } else if (check) {
    if (!sameFiles(guides, HERE) || page !== readFileSync(SKILL, 'utf8')) { console.error(`mcp/guides, or the head or version of skills/blink, differs from @blinkdotnew/cli@${version}. Change it in blink-sdk packages/cli, then run: node scripts/sync-guides.mjs`); process.exitCode = 1 } else console.log(`mcp/guides is the copy of @blinkdotnew/cli@${version}`)
  } else {
    for (const name of readdirSync(HERE)) rmSync(join(HERE, name), { recursive: true })
    cpSync(guides, HERE, { recursive: true })
    if (page !== readFileSync(SKILL, 'utf8')) { writeFileSync(SKILL, page); bumpPlugin() }
    writeFileSync(SOURCE, `${JSON.stringify({ package: '@blinkdotnew/cli', version }, null, 2)}\n`)
    console.log(`${filesIn(HERE).length} files from @blinkdotnew/cli@${version}`)
  }
} finally { rmSync(tmp, { recursive: true, force: true }) }
