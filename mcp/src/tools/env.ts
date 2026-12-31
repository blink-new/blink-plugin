import { readFile } from 'node:fs/promises'
import { z } from 'zod'
import { appRequest, ToolRefusal } from '../lib/api.js'
import { confirmed, confirmInput } from '../lib/confirm.js'
import { envLine, isEnvName, parseEnv, type EnvEntry } from '../lib/env-text.js'
import { savePrivately } from '../lib/local-file.js'
import { fileToSend, fileToWrite } from '../lib/project-folder.js'
import { at } from '../shared/api-path.js'

interface Stored { id: string; key: string; value?: string }
const projectId = z.string()
const vault = (id: string) => at`/api/projects/${id}/secrets`
const stored = async (id: string, query = ''): Promise<Stored[]> => ((await appRequest(`${vault(id)}${query}`)) as { secrets?: Stored[] }).secrets ?? []
/** A .env file may be read here, and no other hidden one: what is in it is stored as a secret and never answered. */
const read = async (file: string) => (await readFile(await fileToSend(file, { secret: true }))).toString('utf-8')
const save = (id: string, { key, value }: EnvEntry) => appRequest(vault(id), { body: { key, value } })

async function set({ projectId, key, value, valueFile }: { projectId: string; key: string; value?: string; valueFile?: string }) {
  if ((value === undefined) === (valueFile === undefined)) throw new ToolRefusal('VALUE_NEEDED', 'Nothing was saved.', 'Give either value, or valueFile, a file in the project that holds it.')
  return save(projectId, { key, value: value ?? (await read(valueFile!)).replace(/[\r\n]+$/, '') })
}

async function remove(input: { projectId: string; key?: string; secretId?: string; confirm?: boolean }) {
  const found = (await stored(input.projectId)).find((s) => (input.key === undefined ? s.id === input.secretId : s.key === input.key))
  if (!found) throw new ToolRefusal('NOT_FOUND', `There is no variable ${input.key ?? input.secretId} in this project. Nothing was deleted.`, 'See the names with blink_env_list.')
  confirmed(`This deletes ${found.key}. Its value can't be brought back, and the backend no longer has it.`, input)
  return appRequest(vault(input.projectId) + at`/${found.id}`, { method: 'DELETE' })
}

/** The file is checked whole before anything is saved. The answer holds names, never values. */
async function importFile({ projectId, file, content }: { projectId: string; file?: string; content?: string }) {
  if ((file === undefined) === (content === undefined)) throw new ToolRefusal('FILE_NEEDED', 'Nothing was saved.', 'Give either file, a .env file in the project, or content, its text.')
  const entries = parseEnv(content ?? await read(file!))
  const wrong = entries.filter((e) => !isEnvName(e.key)).map((e) => e.key), empty = entries.filter((e) => !e.value.trim()).map((e) => e.key)
  if (!entries.length) throw new ToolRefusal('NO_VARIABLES', 'There are no KEY=VALUE pairs in it. Nothing was saved.', 'Give a .env file.')
  if (wrong.length || empty.length) throw new ToolRefusal('NOT_VALID', `${[wrong.length && `Names hold only A-Z, 0-9 and _: ${wrong.join(', ')}.`, empty.length && `Without a value: ${empty.join(', ')}.`].filter(Boolean).join(' ')} Nothing was saved.`, 'Correct them, or take them out.')
  const there = new Set((await stored(projectId)).map((s) => s.key)), saved: string[] = []
  for (const entry of entries) {
    try { await save(projectId, entry) } catch (error) {
      if (error instanceof Error) error.message = `${entry.key} was not saved. Saved before it: ${saved.join(', ') || 'none'}. ${error.message}`
      throw error
    }
    saved.push(entry.key)
  }
  return { saved, replaced: saved.filter((key) => there.has(key)) }
}

async function exportFile({ projectId, saveTo: asked, replace }: { projectId: string; saveTo: string; replace?: boolean }) {
  const saveTo = await fileToWrite(asked, { env: true, replace })
  const secrets = await stored(projectId, '?reveal=1'), hidden = secrets.filter((s) => typeof s.value !== 'string')
  if (hidden.length) throw new Error(`Blink gave no value for ${hidden.map((s) => s.key).join(', ')}, so no file was written.`)
  await savePrivately(saveTo, secrets.map((s) => `${envLine({ key: s.key, value: s.value! })}\n`).join(''), replace)
  return { saved_to: saveTo, names: secrets.map((s) => s.key), note: 'It holds the values. Keep it out of git.' }
}

export const envTools = {
  blink_env_list: {
    description: 'List the names of a project’s environment variables (secrets). Values stay hidden.',
    inputSchema: z.strictObject({ projectId }),
    execute: async ({ projectId }: { projectId: string }) =>
      appRequest(vault(projectId)),
  },
  blink_env_set: {
    description: 'Create or replace an environment variable. For a secret that is in a file, give valueFile, so the value never passes through this conversation.',
    inputSchema: z.strictObject({
      projectId,
      key: z.string().describe('Variable name (UPPER_SNAKE_CASE)'),
      value: z.string().optional().describe('Variable value'),
      valueFile: z.string().optional().describe('Path of a file in the project that holds the value, such as a private key, instead of value'),
    }),
    execute: set,
  },
  blink_env_reveal: {
    description: 'Show the value of ONE environment variable. It becomes part of this conversation, so call it only when the user asks to see the value; to use the values in a local file, call blink_env_export.',
    inputSchema: z.strictObject({ projectId, key: z.string() }),
    execute: async (input: { projectId: string; key: string }) => {
      const found = (await stored(input.projectId, `?reveal=1&key=${encodeURIComponent(input.key)}`)).find((s) => s.key === input.key)
      if (!found) throw new ToolRefusal('NOT_FOUND', `There is no variable ${input.key} in this project.`, 'See the names with blink_env_list.')
      return { key: found.key, value: found.value }
    },
  },
  blink_env_import: {
    description: 'Save every variable of a .env file in the project. Names that are there get the new value. The file is checked whole first; the answer holds names only.',
    inputSchema: z.strictObject({ projectId, file: z.string().optional().describe('Path of the .env file in the project'), content: z.string().optional().describe('Its text, instead of file') }),
    execute: importFile,
  },
  blink_env_export: {
    description: 'Write all environment variables with their values into a .env file on this computer. The answer holds names only.',
    inputSchema: z.strictObject({ projectId, saveTo: z.string().describe('Path in the project, such as .env.local'), replace: z.boolean().optional().describe('true: replace the file that is there') }),
    execute: exportFile,
  },
  blink_env_delete: {
    description: 'Delete an environment variable, by its name',
    inputSchema: z.strictObject({ projectId, key: z.string().optional().describe('Its name'), secretId: z.string().optional().describe('Its id (sec_xxx), instead of key'), ...confirmInput }),
    execute: remove,
  },
}
