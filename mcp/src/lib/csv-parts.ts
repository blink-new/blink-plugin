/** A CSV text cut into parts a request can carry. Where a row ends has to be known here, by the rules of the server (auto-engineer src/lib/database-import/csv.ts). The CLI has the same file: change both together. */
export interface CsvPart { csv: string; firstLine: number; rows: number }

const MAX_ROWS = 5_000, MAX_CHARS = 1_000_000

/** Excel's plain CSV is Windows-1252, so bytes that are not valid UTF-8 are read as that. A byte mark names UTF-16, and is never part of the text. */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes)
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch { return new TextDecoder('windows-1252').decode(bytes) }
}

function separatorOf(text: string): string {
  const seen = new Map([[',', 0], [';', 0], ['\t', 0]])
  let quoted = false
  for (const ch of text) {
    if (ch === '"') quoted = !quoted
    else if (ch === '\n' && !quoted) break
    else if (!quoted && seen.has(ch)) seen.set(ch, seen.get(ch)! + 1)
  }
  return [...seen].reduce((best, one) => (one[1] > best[1] ? one : best))[0]
}

function rowStarts(text: string): number[] {
  const separator = separatorOf(text), starts = [0]
  let quoted = false, atStart = true, opened = 0
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch !== '"') continue
      if (text[i + 1] === '"') i++
      else { quoted = false; atStart = i === opened + 1 }
    } else if (ch === '"' && atStart) { quoted = true; opened = i }
    else if (ch === separator) atStart = true
    else if (ch === '\n') { atStart = true; starts.push(i + 1) }
    else if (ch !== '\r' || text[i + 1] !== '\n') atStart = false
  }
  if (starts.at(-1) !== text.length) starts.push(text.length)
  return starts
}

/** Every part has the line of names on top. `fromLine` leaves out the rows before that line. */
export function csvParts(raw: string, fromLine = 2, maxRows = MAX_ROWS, maxChars = MAX_CHARS): CsvPart[] {
  const text = raw.replace(/^\uFEFF/, ''), starts = rowStarts(text), names = text.slice(0, starts[1] ?? 0), parts: CsvPart[] = []
  const head = names.endsWith('\n') ? names : `${names}\n`, last = starts.length - 1
  for (let row = Math.max(1, fromLine - 1); row < last;) {
    let end = row + 1
    while (end < last && end - row < maxRows && starts[end + 1] - starts[row] <= maxChars) end++
    parts.push({ csv: head + text.slice(starts[row], starts[end]), firstLine: row + 1, rows: end - row })
    row = end
  }
  return parts
}
