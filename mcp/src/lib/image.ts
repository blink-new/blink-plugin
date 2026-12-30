import { readFileSync, statSync } from 'node:fs'
import { basename, extname } from 'node:path'
import { fileToSend } from './project-folder.js'

const TYPES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml' }
const MOST_BYTES = 4 * 1024 * 1024

/** A picture of the project as a form. A path to anything else is refused before the file is read. */
export async function imageForm(asked: string, kinds: string[]): Promise<FormData> {
  const type = TYPES[extname(asked).toLowerCase()]
  if (!type || !kinds.includes(type)) throw new Error(`${asked} is not a picture Blink takes here. Use ${kinds.map((kind) => kind.replace('image/', '').replace('+xml', '')).join(', ')}. Nothing was changed.`)
  const file = await fileToSend(asked)
  if (statSync(file).size > MOST_BYTES) throw new Error(`${asked} is larger than 4 MB. Nothing was changed.`)
  const form = new FormData()
  form.append('file', new Blob([new Uint8Array(readFileSync(file))], { type }), basename(file))
  return form
}
