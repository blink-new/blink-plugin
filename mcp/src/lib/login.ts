import { readFileSync } from 'node:fs'
import { blinkFile, savePrivate } from './private-file.js'

/**
 * The logins in the CLI's own config file (blink-sdk packages/cli/src/lib/config.ts), so a login made here counts there and
 * the other way round. `[default]` is the one in use; logins to other workspaces wait under their id, `[wsp_…]`. Read on
 * each call, so a login made while this server runs counts at once.
 */
export interface SavedLogin { api_key: string; workspace_id?: string; workspace_name?: string; email?: string }
type Sections = Record<string, Record<string, string>>

const file = () => blinkFile('config.toml')

function readSections(): Sections {
  let text: string
  try {
    text = readFileSync(file(), 'utf8')
  } catch {
    return {}
  }
  const sections: Sections = {}
  let section = 'default'
  for (const line of text.split('\n').map((l) => l.trim())) {
    section = /^\[(.+)\]$/.exec(line)?.[1] ?? section
    const pair = /^(\w+)\s*=\s*"?([^"]*)"?$/.exec(line)
    if (pair) (sections[section] ??= {})[pair[1]] = pair[2]
  }
  return sections
}

/** A name somebody chose must not end its own quotes and start another line. */
const lineOf = ([name, value]: [string, string | undefined]) => (value ? [`${name} = "${value.replace(/["\n\r\\]/g, ' ')}"`] : [])
const save = (sections: Sections): void =>
  savePrivate(file(), Object.entries(sections).map(([name, values]) => [`[${name}]`, ...Object.entries(values).flatMap(lineOf)].join('\n')).join('\n\n'))

const loginIn = (values: Record<string, string> | undefined): SavedLogin | undefined =>
  values?.api_key?.startsWith('blnk_ak_') ? values as unknown as SavedLogin : undefined

export const currentLogin = (): SavedLogin | undefined => loginIn(readSections().default)

/** The workspace key of the login in use. */
export const storedLogin = (): string | undefined => currentLogin()?.api_key

export const savedLogins = (): SavedLogin[] => Object.values(readSections()).flatMap((values) => loginIn(values) ?? [])

/** The saved login to a workspace, by its id or its name. In use or not. */
export function savedLogin(workspace: string): SavedLogin | undefined {
  const logins = savedLogins()
  return logins.find((one) => one.workspace_id === workspace) ?? logins.find((one) => one.workspace_name?.toLowerCase() === workspace.toLowerCase())
}

type NewLogin = SavedLogin & { workspace_id: string }
const valuesOf = ({ api_key, workspace_id, workspace_name = '', email = '' }: NewLogin) => ({ api_key, workspace_id, workspace_name, email })

/** Makes this the login in use. The one before stays under its workspace's id, so going back to it needs no browser. */
export function useLogin(login: NewLogin): void {
  const sections = readSections()
  const before = sections.default
  if (before?.api_key && before.workspace_id !== login.workspace_id) sections[before.workspace_id ?? 'previous'] = before
  delete sections[login.workspace_id]
  save({ ...sections, default: valuesOf(login) })
}

/** Keeps a login to another workspace for later, without using it now. */
export const keepLogin = (login: NewLogin): void => save({ ...readSections(), [login.workspace_id]: valuesOf(login) })

/** Drops the saved logins with this key: it no longer works. */
export function forgetLogin(apiKey: string): void {
  save(Object.fromEntries(Object.entries(readSections()).filter(([, values]) => values.api_key !== apiKey)))
}
