#!/usr/bin/env node
/**
 * Copies the files the MCP server shares with the CLI (which files a deploy uploads and which it never does, how it
 * sends them, which deployment a rollback means) into mcp/src/shared/. The CLI's repo owns them, so never edit them here.
 *   node mcp/scripts/sync-cli-files.mjs                  write from the CLI on npm
 *   node mcp/scripts/sync-cli-files.mjs --check          exit 1 if one differs
 *   node mcp/scripts/sync-cli-files.mjs --from <dir>     read <dir> (a checkout's packages/cli) instead
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const SHARED = fileURLToPath(new URL('../src/shared/', import.meta.url))
const PUBLISHED = 'https://unpkg.com/@blinkdotnew/cli@latest'

const args = process.argv.slice(2)
const check = args.includes('--check')
const from = args.includes('--from') ? args[args.indexOf('--from') + 1] : undefined
if (args.includes('--from') && !existsSync(from ?? '')) {
  console.error('--from needs the folder of the CLI package')
  process.exit(2)
}

/** null when that CLI has no such file: one from before it shared them. */
async function source(name, attempt = 1) {
  if (from) return existsSync(join(from, 'src/shared', name)) ? readFileSync(join(from, 'src/shared', name), 'utf8') : null
  try {
    const res = await fetch(`${PUBLISHED}/src/shared/${name}`, { signal: AbortSignal.timeout(15_000) })
    if (res.status === 404) return null
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return await res.text()
  } catch (error) {
    if (attempt >= 3) throw new Error(`${PUBLISHED}/src/shared/${name}: ${error.message}`)
    await new Promise((resolve) => setTimeout(resolve, 1000 * attempt))
    return source(name, attempt + 1)
  }
}

let differ = 0
for (const name of readdirSync(SHARED)) {
  const theirs = await source(name)
  const same = theirs === readFileSync(join(SHARED, name), 'utf8')
  if (theirs !== null && !same) differ += 1
  if (theirs !== null && !same && !check) writeFileSync(join(SHARED, name), theirs)
  console.log(`${theirs === null ? 'not there yet' : same ? 'same' : check ? 'DIFFERS' : 'updated'}\t${name}`)
}
if (check && differ) {
  console.error(`\n${differ} file(s) differ from the CLI's. Run: node mcp/scripts/sync-cli-files.mjs`)
  process.exit(1)
}
