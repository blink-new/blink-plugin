/** The text of a .env file, read as the console reads it and written so that it reads back the same. The CLI has the same file (blink-sdk packages/cli/src/lib/env-text.ts): change both together. */

export interface EnvEntry { key: string; value: string }

// A quoted value may span lines, as a PEM key does.
const ENTRY = /^[ \t]*(?:export[ \t]+)?([A-Za-z_][\w.-]*)[ \t]*=([ \t]*(?:"(?:\\[\s\S]|[^"\\])*"|'[^']*'|`[^`]*`)|[^\r\n]*?)(?:[ \t]+#[^\r\n]*)?[ \t]*$/gm

function unquote(raw: string): string {
  const text = raw.trim(), quote = text[0]
  if (text.length < 2 || !'"\'`'.includes(quote) || !text.endsWith(quote)) return text
  const inner = text.slice(1, -1)
  return quote === '"' ? inner.replace(/\\([nr"])/g, (_, ch: string) => (ch === 'n' ? '\n' : ch === 'r' ? '\r' : ch)) : inner
}

/** The last one wins when a name repeats, as everywhere a .env file is read. */
export function parseEnv(text: string): EnvEntry[] {
  const found = new Map<string, string>()
  for (const [, key, value] of text.replace(/^\uFEFF/, '').matchAll(ENTRY)) found.set(key, unquote(value))
  return [...found].map(([key, value]) => ({ key, value }))
}

const readsBack = (line: string, value: string) => { const [one, ...more] = parseEnv(line); return !more.length && one?.value === value }

/** As it is where that reads back the same; else in the first quotes that do. */
export function envLine({ key, value }: EnvEntry): string {
  const ways = [value, `'${value}'`, `\`${value}\``, `"${value.replace(/"/g, '\\"').replace(/\r/g, '\\r').replace(/\n/g, '\\n')}"`]
  const written = ways.map((way) => `${key}=${way}`)
  return written.find((line) => readsBack(line, value)) ?? written[3]
}

/** The names Blink takes. */
export const isEnvName = (key: string): boolean => /^[A-Z][A-Z0-9_]*$/.test(key)
