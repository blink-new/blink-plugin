import { chmod, mkdir, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

/** A secret goes from here into a file only this user can read, and never into an answer. `file` comes from fileToWrite, which has checked it. */
export async function savePrivately(file: string, text: string, replace = false): Promise<void> {
  await mkdir(dirname(file), { recursive: true })
  // A file that is there keeps the rights it has, so they are taken away before the secret is in it.
  if (replace) await chmod(file, 0o600).catch(() => undefined)
  await writeFile(file, text, { mode: 0o600, flag: replace ? 'w' : 'wx' })
}
