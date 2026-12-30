import { existsSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { findBuildDirs, isInside } from '../shared/build-folder.js'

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

/** A file a tool was asked to send. The same limits as for a folder. */
export async function fileToSend(asked: string): Promise<string> {
  const projects = await projectFolders()
  if (!projects.length) throw new Error(NO_PROJECT)
  const named = projects.map((project) => resolve(project, asked)).find((path) => statSync(path, { throwIfNoEntry: false })?.isFile())
  if (!named) throw new Error(`File not found: ${asked}. Paths count from ${projects.join(' or ')}.`)
  const file = realpathSync(named)
  const project = projects.find((p) => isInside(p, file))
  if (!project || relative(project, file).split(sep).some(NEVER)) throw new Error(`${named} is not a file of the project that may be sent (${projects.join(', ')}), so nothing was sent.`)
  return file
}

/** Where a tool may save a file: a new one, inside the project. Never over one that is there. */
export async function placeToSave(asked: string): Promise<string> {
  const projects = await projectFolders()
  if (!projects.length) throw new Error(NO_PROJECT)
  const wanted = resolve(projects[0], asked)
  const folder = real(dirname(wanted))
  if (!folder || !projects.some((project) => isInside(project, folder))) throw new Error(`${wanted} is not in a folder of the project (${projects.join(', ')}), so nothing was saved.`)
  const file = join(folder, basename(wanted))
  if (existsSync(file)) throw new Error(`${file} is there already, and nothing was changed. Name another file.`)
  return file
}
