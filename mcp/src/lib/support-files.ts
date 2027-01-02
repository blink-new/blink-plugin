import { readFile, stat } from 'node:fs/promises'
import { basename, extname } from 'node:path'
import { appRequest, ToolRefusal } from './api.js'
import { fileToSend } from './project-folder.js'

const LARGEST = 10 * 1024 * 1024, LONGEST_NAME = 200
interface Upload { upload: { url: string; method: string; headers: Record<string, string> }; attachment: Record<string, unknown> }

/** What support takes as it is. Every other text, such as a log or a piece of code, goes as plain text. */
const TYPES: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', pdf: 'application/pdf', csv: 'text/csv', json: 'application/json', zip: 'application/zip',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
}

function isText(bytes: Uint8Array): boolean {
  if (bytes.includes(0)) return false
  try { new TextDecoder('utf-8', { fatal: true }).decode(bytes); return true } catch { return false }
}

/**
 * Only files of the project, never a hidden one, and all of them are looked at before the first goes out. Read once and
 * whole: Blink is told the exact number of bytes, and a log may grow in between.
 */
async function checked(path: string) {
  const file = await fileToSend(path), { size } = await stat(file)
  if (size > LARGEST) throw new ToolRefusal('FILE_TOO_LARGE', `${path} has ${(size / 1024 / 1024).toFixed(1)} MB. A file can have up to 10 MB. Nothing was sent.`, 'Send a smaller file, or the part that matters.')
  const bytes = new Uint8Array(await readFile(file)), type = TYPES[extname(file).slice(1).toLowerCase()] ?? (isText(bytes) ? 'text/plain' : undefined)
  if (!bytes.length) throw new ToolRefusal('FILE_EMPTY', `${path} is empty. Nothing was sent.`, 'Leave it out, or name another file.')
  if (!type) throw new ToolRefusal('FILE_NOT_TAKEN', `${path} is no file that support can open. Nothing was sent.`, 'It takes pictures (JPEG, PNG, GIF, WebP), PDF, Word, Excel, ZIP and any text.')
  return { name: basename(file).slice(-LONGEST_NAME), type, bytes }
}

/** Puts the files where support reads them. Answers with what the message has to carry, just as Blink gave it. */
export async function attach(paths: string[] = [], ticketId?: string): Promise<Record<string, unknown>[]> {
  const files = await Promise.all(paths.map(checked)), attached: Record<string, unknown>[] = []
  for (const { name, type, bytes } of files) {
    const { upload, attachment } = await appRequest('/api/v1/support/uploads', { body: { filename: name, content_type: type, size: bytes.length, ...(ticketId && { ticket_id: ticketId }) } }) as Upload
    const res = await fetch(upload.url, { method: upload.method, headers: upload.headers, body: bytes })
    if (!res.ok) throw new Error(`${name} could not be sent (HTTP ${res.status}), so the message was not sent either. Call the tool again.`)
    attached.push(attachment)
  }
  return attached
}
