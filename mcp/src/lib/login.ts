import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

/**
 * The workspace key `blink login` saved: `api_key` of the default profile in the CLI's own config file
 * (blink-sdk packages/cli/src/lib/config.ts). Read on each call, so a login made while this server runs counts.
 */
export function storedLogin(): string | undefined {
  let text: string
  try {
    text = readFileSync(join(homedir(), '.config', 'blink', 'config.toml'), 'utf8')
  } catch {
    return undefined
  }
  let section = 'default'
  for (const line of text.split('\n').map((l) => l.trim())) {
    section = /^\[(.+)\]$/.exec(line)?.[1] ?? section
    const key = /^api_key\s*=\s*"?(blnk_ak_[^"\s]+)"?$/.exec(line)?.[1]
    if (key && section === 'default') return key
  }
  return undefined
}
