import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * The guides of the blink CLI, copied from npm by scripts/sync-guides.mjs. blink.new's remote MCP server gives the same files
 * the same way: auto-engineer src/lib/mcp-oauth/guides.ts. Change both together.
 */
export interface GuideFile { uri: string; text: string }
export interface Guide { name: string; topic: string; frontmatter: Record<string, unknown> & { name: string; description: string }; /** SKILL.md first, then its references. */ files: GuideFile[] }

/** `../guides` from the built dist/index.js, `../../guides` from this source file. */
function guidesDir(): string {
  const here = dirname(fileURLToPath(import.meta.url))
  const root = [join(here, '../guides'), join(here, '../../guides')].find((dir) => existsSync(dir))
  if (!root) throw new Error('The guides are missing from this install of @blinkdotnew/mcp.')
  return root
}

const unquoted = (value: string) => value.trim().replace(/^"(.*)"$/, '$1')

/** One line for each value, `metadata` one level deep: the CLI's guides.test.ts keeps them so. */
export function frontmatterOf(text: string): Guide['frontmatter'] {
  const out: Record<string, unknown> = {}
  let nested: Record<string, string> | undefined
  for (const line of text.slice(4, text.indexOf('\n---', 3)).split('\n')) {
    const [, indent, key, value] = /^( *)([\w-]+):(.*)$/.exec(line) ?? []
    if (!key) continue
    if (indent && nested) nested[key] = unquoted(value)
    else if (value.trim()) out[key] = unquoted(value)
    else out[key] = nested = {}
  }
  return out as Guide['frontmatter']
}

function readGuide(root: string, name: string): Guide {
  const file = (path: string): GuideFile => ({ uri: `skill://${name}/${path}`, text: readFileSync(join(root, name, path), 'utf8') })
  const refs = join(root, name, 'references')
  const files = [file('SKILL.md'), ...(existsSync(refs) ? readdirSync(refs).sort().map((ref) => file(`references/${ref}`)) : [])]
  return { name, topic: name.replace(/^blink-/, ''), frontmatter: frontmatterOf(files[0].text), files }
}

let read: Guide[] | undefined
/** The one to start with comes first. */
export const guides = (): Guide[] => (read ??= readdirSync(guidesDir()).filter((name) => existsSync(join(guidesDir(), name, 'SKILL.md'))).sort()
  .sort((a, b) => Number(b === 'blink') - Number(a === 'blink')).map((name) => readGuide(guidesDir(), name)))

const refName = (file: GuideFile) => file.uri.replace(/^.*\/references\//, '').replace(/\.md$/, '')
const refsOf = (guide: Guide) => guide.files.slice(1).map(refName)

/** The guides speak to a terminal first. Read here, a tool does the same wherever the guide names one. */
const HOW_TO_READ = 'Where this guide shows a `blink` command, use the MCP tool it names for the same thing. Where it names none, run the command in a terminal: `npx -y @blinkdotnew/cli@latest` in place of `blink`. `blink skills get <topic> --ref <name>` is this tool with `topic` and `ref`.'

export function guideFor(topic = 'blink', ref?: string): string {
  const asked = topic.toLowerCase()
  const guide = guides().find((g) => g.topic === asked || g.name === asked) ?? guides().find((g) => String((g.frontmatter.metadata as Record<string, string> | undefined)?.commands ?? '').split(' ').includes(asked))
  if (!guide) throw new Error(`No guide for "${topic}". Topics: ${guides().map((g) => g.topic).join(', ')}`)
  if (!ref) return `${HOW_TO_READ}\n\n${guide.files[0].text.replace(/^---\n[\s\S]*?\n---\n+/, '')}`
  const file = guide.files.slice(1).find((f) => refName(f) === ref.replace(/^references\//, '').replace(/\.md$/, ''))
  if (!file) throw new Error(`The ${guide.topic} guide has no reference "${ref}". ${refsOf(guide).length ? `It has: ${refsOf(guide).join(', ')}` : 'It has none.'}`)
  return file.text
}

/** An entry of the MCP skills extension (SEP-2640): the frontmatter as it stands, and each file with its digest and size. */
export const skillEntry = (guide: Guide) => ({
  uri: guide.files[0].uri,
  frontmatter: guide.frontmatter,
  resources: guide.files.map(({ uri, text }) => ({ uri, digest: `sha256:${createHash('sha256').update(text).digest('hex')}`, size: Buffer.byteLength(text) })),
})

export const instructions = (): string => `Blink Cloud: the backend and hosting for an app. Before your first Blink task call blink_guide without a topic: it says how to connect, which key goes where and what to do when a call fails or needs a person. Then call blink_guide with the topic you are about to work on, and only then use the other tools or write code. When the user wants a backend, an API or a live site and nobody is signed in, call blink_login first and end your turn with a message that holds the link, the code and one sentence why. Everything else, or when nobody can answer, starts without an account with blink_project_start. Topics: ${guides().slice(1).map((g) => g.topic).join(', ')}.`
