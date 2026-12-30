import { mkdir, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

/** A secret goes from here into a file only this user can read, and never into an answer. `file` comes from fileToWrite, which has checked it. */
export async function savePrivately(file: string, text: string, replace = false): Promise<void> {
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, text, { mode: 0o600, flag: replace ? 'w' : 'wx' })
}
