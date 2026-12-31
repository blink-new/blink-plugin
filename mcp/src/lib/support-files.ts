import { readFile, stat } from 'node:fs/promises'
import { basename } from 'node:path'
import { appRequest, ToolRefusal } from './api.js'
import { typeOfFile } from './project-files.js'
import { fileToSend } from './project-folder.js'

const LARGEST = 10 * 1024 * 1024
interface Upload { upload: { url: string; method: string; headers: Record<string, string> }; attachment: Record<string, unknown> }

/** Only files of the project, never a hidden one, and all of them are looked at before the first goes out. */
async function checked(path: string) {
  const file = await fileToSend(path), { size } = await stat(file)
  if (!size) throw new ToolRefusal('FILE_EMPTY', `${path} is empty. Nothing was sent.`, 'Leave it out, or name another file.')
  if (size > LARGEST) throw new ToolRefusal('FILE_TOO_LARGE', `${path} has ${(size / 1024 / 1024).toFixed(1)} MB. A file can have up to 10 MB. Nothing was sent.`, 'Send a smaller file, or the part that matters.')
  return { file, name: basename(file), size }
}

/** Puts the files where support reads them. Answers with what the message has to carry, just as Blink gave it. */
export async function attach(paths: string[] = [], ticketId?: string): Promise<Record<string, unknown>[]> {
  const files = await Promise.all(paths.map(checked)), attached: Record<string, unknown>[] = []
  for (const { file, name, size } of files) {
    const { upload, attachment } = await appRequest('/api/v1/support/uploads', { body: { filename: name, content_type: typeOfFile(name), size, ...(ticketId && { ticket_id: ticketId }) } }) as Upload
    const res = await fetch(upload.url, { method: upload.method, headers: upload.headers, body: new Uint8Array(await readFile(file)) })
    if (!res.ok) throw new Error(`${name} could not be sent (HTTP ${res.status}), so the message was not sent either. Call the tool again.`)
    attached.push(attachment)
  }
  return attached
}
