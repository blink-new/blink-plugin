import { chmodSync, existsSync, mkdirSync, realpathSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

/** The folder this server and the CLI share. */
export const blinkFile = (...name: string[]): string => join(homedir(), '.config', 'blink', ...name)

/** Saves a file that holds a key, readable by this user alone, in one step: whoever reads meanwhile sees the old file or the new one. */
export function savePrivate(file: string, text: string): void {
  const dir = dirname(file)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  // Somebody else's folder can't be changed. The file itself is private all the same.
  try { chmodSync(dir, 0o700) } catch { /* the save still counts */ }
  const target = existsSync(file) ? realpathSync(file) : file
  const next = `${target}.${process.pid}`
  writeFileSync(next, text, { mode: 0o600 })
  renameSync(next, target)
}
