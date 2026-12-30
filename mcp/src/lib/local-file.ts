import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { fileToSend } from './project-folder.js'

/** A secret goes from here into a file only this user can read, and never into an answer. `file` comes from fileToWrite, which has checked it. */
export async function savePrivately(file: string, text: string, replace = false): Promise<void> {
  await mkdir(dirname(file), { recursive: true })
  // A file that is there keeps the rights it has, so they are taken away before the secret is in it.
  if (replace) await chmod(file, 0o600).catch(() => undefined)
  await writeFile(file, text, { mode: 0o600, flag: replace ? 'w' : 'wx' })
}

/** A secret the user put into a file of the project never passes through the conversation. `text`: the secret itself, when there is no file. */
export async function secretOf(text: string | undefined, file: string | undefined): Promise<string | undefined> {
  if (!file) return text
  const read = (await readFile(await fileToSend(file), 'utf-8')).trim()
  if (!read) throw new Error(`${file} is empty. Nothing was saved.`)
  return read
}
