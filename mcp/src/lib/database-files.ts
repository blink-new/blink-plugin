import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { open, rename, rm, stat } from 'node:fs/promises'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { ToolRefusal } from './api.js'

// A whole database as one SQLite file, between this computer and db-files.blink.new. The same protocol as the CLI's
// src/lib/database-file.ts: change both together. A tool call has to end within about a minute, so a large file takes several.

export interface Link { url: string; grant: string; expires_at: string }

const SUM_BYTES = 32, TRIES = 4
export const sizeOf = async (file: string): Promise<number> => (await stat(file).catch(() => null))?.size ?? 0

async function refusal(res: Response): Promise<Error> {
  const { error, code } = (await res.json().catch(() => ({}))) as { error?: string; code?: string }
  return Object.assign(new Error(error ?? `HTTP ${res.status}`), { code })
}

/** `lead` bytes that only keep the line from going silent, `left` bytes of the file, then the whole file's SHA-256. */
async function* fileIn(answer: AsyncIterable<Uint8Array>, lead: number, left: number, sum: Uint8Array[]) {
  for await (const chunk of answer) {
    const rest = chunk.subarray(Math.min(lead, chunk.length)), mine = rest.subarray(0, left)
    lead -= chunk.length - rest.length; left -= mine.length
    if (mine.length) yield mine
    if (rest.length > mine.length) sum.push(rest.subarray(mine.length))
  }
}

async function sha256(file: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file, { highWaterMark: 1024 * 1024 })) hash.update(chunk as Buffer)
  return hash.digest('hex')
}

/** Goes on from where `part` ends until the file is whole or the time is up. True once it is byte for byte the server's. */
export async function downloadInto({ url, grant }: Link, part: string, bytes: number, seconds: number): Promise<boolean> {
  const stop = AbortSignal.timeout(seconds * 1000), from = await sizeOf(part), sum: Uint8Array[] = []
  try {
    const res = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${grant}`, 'Go-On-From': String(from) }, signal: stop })
    const lead = res.headers.get('Lead-Bytes')
    if (!res.ok || !res.body || lead === null) throw await refusal(res)
    const answer = Readable.fromWeb(res.body as import('node:stream/web').ReadableStream)
    await pipeline(answer, (chunks) => fileIn(chunks, Number(lead), bytes - from, sum), createWriteStream(part, { flags: from ? 'a' : 'w', mode: 0o600 }), { signal: stop })
  } catch (error) {
    if (stop.aborted || (await sizeOf(part)) > from) return false // what has arrived stays, and the next call goes on
    throw error
  }
  const all = Buffer.concat(sum)
  if (all.length !== SUM_BYTES) return false
  if (await sha256(part) === all.toString('hex')) return true
  await rm(part, { force: true })
  throw new Error('The file is not the one Blink sent, so it was not kept. Call the tool again.')
}

export const finish = (part: string, file: string): Promise<void> => rename(part, file)

/** What the database host takes: pages of 4096 bytes, UTF-8, no auto-vacuum, write-ahead mode. The CLI rewrites any other file by itself. */
export async function checkDatabaseFile(file: string): Promise<number> {
  const size = await sizeOf(file)
  if (!size) throw new ToolRefusal('FILE_NOT_FOUND', `There is no file ${file} on this computer. Nothing was changed.`, 'Give the full path of a SQLite file.')
  const handle = await open(file), header = new Uint8Array(100)
  try { await handle.read(header, 0, 100, 0) } finally { await handle.close() }
  if (Buffer.from(header.subarray(0, 15)).toString() !== 'SQLite format 3') throw new ToolRefusal('NOT_A_DATABASE', `${file} is not a SQLite file. Nothing was changed.`, 'For SQL text use blink_db_query, for CSV blink_db_import_csv.')
  const view = new DataView(header.buffer)
  const fits = view.getUint16(16) === 4096 && header[18] === 2 && header[19] === 2 && view.getUint32(52) === 0 && view.getUint32(56) === 1 && (await sizeOf(`${file}-wal`)) === 0
  if (!fits) throw new ToolRefusal('FILE_NEEDS_REWRITE', `${file} has to be rewritten before Blink can take it. Nothing was changed.`, `The CLI does that by itself: npx @blinkdotnew/cli@latest db restore --file ${file}`)
  return size
}

/** Four parts at a time; one that fails is sent again. */
export async function uploadParts({ url, grant }: Link, file: string, size: number, chunkSize: number): Promise<void> {
  const all = Math.ceil(size / chunkSize), handle = await open(file)
  let next = 0
  const send = async (n: number) => {
    const length = Math.min(chunkSize, size - n * chunkSize), part = new Uint8Array(length)
    await handle.read(part, 0, length, n * chunkSize)
    for (let failed = 0; ;) {
      const res = await fetch(`${url}/${n}`, { method: 'PUT', headers: { Authorization: `Bearer ${grant}` }, body: part }).catch((error: unknown) => error as Error)
      if (res instanceof Response && res.ok) return
      if (++failed >= TRIES) throw new Error(`Part ${n + 1} of ${all} could not be sent: ${(res instanceof Response ? await refusal(res) : res).message} The live database was not changed.`)
    }
  }
  try { await Promise.all(Array.from({ length: Math.min(4, all) }, async () => { while (next < all) await send(next++) })) } finally { await handle.close() }
}
