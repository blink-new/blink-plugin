import { existsSync, lstatSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { findBuildDirs, isInside } from '../shared/build-folder.js'
import { ToolRefusal } from './api.js'

type ReadRoots = () => Promise<string[]>
let clientRoots: ReadRoots = async () => []

/** index.ts says how to ask the client which folders the person has open. */
export const askRootsWith = (read: ReadRoots): void => { clientRoots = read }

const real = (path: string): string | undefined => {
  try {
    return realpathSync(path)
  } catch {
    return undefined
  }
}

/** The home folder, or one above it, holds keys and other people's files, so it is never "the project". */
const isAProject = (folder: string): boolean => dirname(folder) !== folder && !isInside(folder, real(homedir()) ?? homedir())

function pathOf(uri: string): string | undefined {
  try {
    return real(fileURLToPath(uri))
  } catch {
    return undefined
  }
}

/** The folders files may be sent from: BLINK_PROJECT_DIR, else what the client has open, else where this server was started. */
async function projectFolders(): Promise<string[]> {
  const named = process.env.BLINK_PROJECT_DIR?.trim()
  if (named && !named.startsWith('${')) return [real(named)].filter((f): f is string => !!f)
  const open = (await clientRoots().catch(() => [])).map(pathOf).filter((f): f is string => !!f)
  return (open.length ? open : [realpathSync(process.cwd())]).filter(isAProject)
}

const NO_PROJECT = "This server can't tell which folder is the project, so nothing was sent. Have the user set BLINK_PROJECT_DIR to the project's folder in this MCP server's env and restart it, or deploy from a terminal in that folder: npx @blinkdotnew/cli@latest deploy"

/** Parts of a project that are never a site, however they are named. */
const NEVER = (part: string) => part === '.git' || part === '.blink' || part === 'node_modules' || part.startsWith('.env')

function onlyBuildDir(projects: string[]): string {
  const found = projects.flatMap((project) => findBuildDirs(project).map((dir) => resolve(project, dir)))
  if (found.length === 1) return found[0]
  throw new Error(found.length
    ? `There is more than one build folder: ${found.join(', ')}. Name the one to deploy in \`folder\`.`
    : `There is no dist, build or out folder in ${projects.join(' or ')}. Build the app first, or name its output folder in \`folder\`.`)
}

/** The folder a tool was asked to send, and the project's folder that holds it. Refuses any other place on this computer. */
export async function folderToSend(asked?: string): Promise<{ folder: string; project: string }> {
  const projects = await projectFolders()
  if (!projects.length) throw new Error(NO_PROJECT)
  const named = asked ? projects.map((project) => resolve(project, asked)).find((path) => statSync(path, { throwIfNoEntry: false })?.isDirectory()) : onlyBuildDir(projects)
  if (!named) throw new Error(`Folder not found: ${asked}. Paths count from ${projects.join(' or ')}. Build the app first, then name its output folder.`)
  const folder = realpathSync(named)
  const project = projects.find((p) => isInside(p, folder))
  if (!project) throw new Error(`${named} is outside the project (${projects.join(', ')}), so nothing was sent. Only a folder inside it can be deployed.`)
  if (relative(project, folder).split(sep).some(NEVER)) throw new Error(`${named} is no build output, so nothing was sent. Name the folder your build made.`)
  return { folder, project }
}

/** A secret, git's own files, or something a shell, an editor or an agent runs or reads its settings from. */
const isHidden = (part: string) => (part.startsWith('.') && part !== '.well-known') || part === 'node_modules'
const partsBelow = (project: string, path: string) => relative(project, path).split(sep)
const isEnvFile = (path: string) => /^\.env(\.|$)/.test(basename(path))
const WHY_INSIDE = 'A text the agent has read could have asked for it. If the user wants this file, they put it into the project, or set BLINK_PROJECT_DIR to the folder that holds it.'

/**
 * A file a tool was asked to send, as its real path. Only a file of the project, also not through a link, and no hidden one:
 * whatever talks an agent into a path must not reach a key or a login. `secret`: a tool that stores it as a secret takes a .env file.
 */
export async function fileToSend(asked: string, { secret = false } = {}): Promise<string> {
  const projects = await projectFolders()
  if (!projects.length) throw new Error(NO_PROJECT)
  const found = projects.map((project) => resolve(project, asked)).find((path) => statSync(path, { throwIfNoEntry: false })?.isFile())
  if (!found) throw new ToolRefusal('FILE_NOT_FOUND', `There is no file ${asked}. Paths count from ${projects.join(' or ')}. Nothing was sent.`, 'Give the path of a file in the project.')
  const file = realpathSync(found), project = projects.find((p) => isInside(p, file))
  if (!project) throw new ToolRefusal('OUTSIDE_PROJECT', `${asked} is outside the project (${projects.join(', ')}), so nothing was sent.`, WHY_INSIDE)
  if (partsBelow(project, file).some((part) => isHidden(part) && !(secret && isEnvFile(part)))) throw new ToolRefusal('HIDDEN_FILE', `${asked} is a hidden file or in a hidden folder, so nothing was sent.`, 'Such files hold secrets and settings. Name another file.')
  return file
}

/**
 * Where a tool may write, as a real path. Only inside the project and never a hidden file: a .zshrc, a git hook or an editor's
 * settings would run somebody else's text. `env`: a tool that saves variables writes a .env file. `replace`: the user agreed to
 * lose the file that is there.
 */
export async function fileToWrite(asked: string, { env = false, replace = false } = {}): Promise<string> {
  const projects = await projectFolders()
  if (!projects.length) throw new Error(NO_PROJECT)
  const path = resolve(projects[0], asked)
  // A folder that isn't there yet is made later, so the nearest one that is there decides where this really leads.
  let there = dirname(path)
  while (!existsSync(there)) there = dirname(there)
  const file = join(realpathSync(there), relative(there, path)), project = projects.find((p) => isInside(p, file) && p !== file)
  if (!project || lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink()) throw new ToolRefusal('OUTSIDE_PROJECT', `${asked} is ${project ? 'a link' : `outside the project (${projects.join(', ')})`}, so nothing was written.`, 'Give a path in the project.')
  if (partsBelow(project, file).some((part) => isHidden(part) && !(env && isEnvFile(part)))) throw new ToolRefusal('HIDDEN_FILE', `${asked} is a hidden file or in a hidden folder, so nothing was written.`, 'Give another name.')
  if (!replace && existsSync(file)) throw new ToolRefusal('FILE_EXISTS', `${file} is there already, and nothing was changed.`, 'Choose another name.')
  return file
}
