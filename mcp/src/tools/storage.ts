import { z } from 'zod'
import { projectResourcesRequest, ToolRefusal } from '../lib/api.js'
import { confirmed, confirmInput } from '../lib/confirm.js'
import {
  downloadFile, filesBelow, folderFor, isFolder, isPrivate, listForUser, moveFiles, parentOf, PRIVATE, removeFiles, storedPath, uploadFile,
  type ListInput, type Move, type StoredFile, type UploadInput,
} from '../lib/project-files.js'
import { at } from '../shared/api-path.js'

const projectId = z.string()
const sizeOf = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`)
const total = (files: StoredFile[]) => `${files.length} ${files.length === 1 ? 'file' : 'files'} (${sizeOf(files.reduce((sum, f) => sum + f.size, 0))})`
const withSlash = (folder: string) => (folder === '' || folder.endsWith('/') ? folder : `${folder}/`)

interface MoveInput { projectId: string; path: string; folder?: string; name?: string; public?: boolean; confirm?: boolean }

/** Where everything goes, checked before a file is touched. */
function destination({ path, folder, name, public: isPublic }: MoveInput): string {
  if (folder === undefined && name === undefined && isPublic === undefined) throw new ToolRefusal('NOTHING_TO_DO', 'Nothing was changed.', 'Give folder, name or public.')
  if (name !== undefined && isFolder(path)) throw new ToolRefusal('FOLDER_NAME', 'Nothing was changed.', 'To rename a folder, give its new path as folder.')
  const here = isFolder(path) ? path : parentOf(path), to = folder === undefined ? here : withSlash(storedPath(folder))
  const into = isPublic === undefined ? to : folderFor(to, isPublic)
  if (isPublic === undefined && isPrivate(into) !== isPrivate(path)) throw new ToolRefusal('CHANGES_VISIBILITY', 'This move would change who can read the file, so nothing was moved.', `Pass public: ${isPrivate(path)} if the user wants that.`)
  if (isFolder(path) && into !== path && into.startsWith(path)) throw new ToolRefusal('INSIDE_ITSELF', `${into} is inside ${path}. Nothing was moved.`, 'Choose another folder.')
  return into
}

async function move(asked: MoveInput) {
  const path = storedPath(asked.path)
  // Only a real change of who can read it is one: `public: true` on a public file is an ordinary move, or nothing at all.
  const input = { ...asked, path, public: asked.public === isPrivate(path) ? asked.public : undefined }
  if (asked.public !== undefined && input.public === undefined && input.folder === undefined && input.name === undefined) return { moved: 0, files: [], failed: [], note: `${path} is ${asked.public ? 'public' : 'private'} already.` }
  const into = destination(input)
  if (!isFolder(path)) return moveFiles(input.projectId, [{ path, folder: into, ...(input.name !== undefined && { name: input.name }) }], input.public)
  if (path === PRIVATE) throw new ToolRefusal('FOLDER_NEEDED', `${PRIVATE} holds every private file of the project. Nothing was changed.`, 'Name a folder in it.')
  const files = await filesBelow(input.projectId, path)
  if (!files.length) return { moved: 0, files: [], failed: [] }
  confirmed(`This moves ${total(files)} from ${path} to ${into || 'the top'}. ${isPrivate(path) ? 'The app no longer finds them at their old paths.' : 'Their public links stop working.'}${input.public ? ' Anyone who has a link can read them then.' : ''}`, input)
  const { files: moved, ...rest } = await moveFiles(input.projectId, files.map((f): Move => ({ path: f.path, folder: `${into}${parentOf(f.path).slice(path.length)}` })), input.public)
  return { ...rest, files: moved.slice(0, 100), ...(moved.length > 100 && { more_files: moved.length - 100 }) }
}

async function remove(input: { projectId: string; path?: string; paths?: string[]; confirm?: boolean }) {
  const asked = [...(input.path === undefined ? [] : [input.path]), ...(input.paths ?? [])].map(storedPath)
  if (!asked.length) throw new ToolRefusal('PATH_NEEDED', 'Nothing was deleted.', 'Give path, or paths for several.')
  const below = (await Promise.all(asked.filter(isFolder).map((folder) => filesBelow(input.projectId, folder)))).flat()
  const single = asked.filter((path) => !isFolder(path)), all = [...new Set([...single, ...below.map((f) => f.path)])]
  const what = [single.length && single.slice(0, 5).join(', ') + (single.length > 5 ? ` and ${single.length - 5} more` : ''), below.length && `${total(below)} below ${asked.filter(isFolder).join(', ')}`].filter(Boolean)
  if (all.length) confirmed(`This deletes ${what.join(', and ')}. Deleted files can't be brought back.`, input)
  const { deleted, failed } = all.length ? await removeFiles(input.projectId, all) : { deleted: 0, failed: [] }
  return { deleted, not_found: all.length - deleted - failed.length, failed }
}

export const storageTools = {
  blink_storage_list: {
    description: 'List files in project storage: one folder, or with recursive every file below it. Private files are under _private/.',
    inputSchema: z.strictObject({
      projectId, prefix: z.string().optional().describe('A folder, ending in /. Default: the top'),
      recursive: z.boolean().optional().describe('true: every file below the folder, up to 1000 a call. The top leaves out _private/, and the answer says so when there are private files'),
      limit: z.number().int().min(1).max(1000).optional(), page: z.string().optional().describe('next_page_token of the answer before'),
    }),
    execute: async ({ projectId, ...input }: ListInput & { projectId: string }) => listForUser(projectId, input),
  },
  blink_storage_upload: {
    description: 'Upload a file of the project (up to 50 MB) from this computer, or text you have. Blink names the stored file; the answer has its path and link. For a private file save the path: its link works for 15 minutes, and blink_storage_url gives the next one.',
    inputSchema: z.strictObject({
      projectId, public: z.boolean().describe('Who can read it. true: anyone who has its link, for logos and pictures every visitor sees. false: only through links you ask for. If in doubt, false'),
      file: z.string().optional().describe('A file of the project on this computer'), content: z.string().optional().describe('The text of the file, instead of file'),
      name: z.string().optional().describe('File name with its ending, such as faq.md. Needed with content'), folder: z.string().optional().describe('Folder to store it in, such as images/'),
    }),
    execute: async ({ projectId, ...input }: UploadInput & { projectId: string }) => uploadFile(projectId, input),
  },
  blink_storage_download: {
    description: "Save a stored file, public or private, in the project's folder on this computer",
    inputSchema: z.strictObject({ projectId, path: z.string().describe('Its path in storage'), saveTo: z.string().describe('Where in the project to write it'), replace: z.boolean().optional().describe('true: replace the file that is there') }),
    execute: async ({ projectId, ...input }: { projectId: string; path: string; saveTo: string; replace?: boolean }) => downloadFile(projectId, input),
  },
  blink_storage_url: {
    description: 'Get a link to a storage file: permanent for a public file, 15 minutes for a private one',
    inputSchema: z.strictObject({ projectId, path: z.string() }),
    execute: async (input: { projectId: string; path: string }) =>
      projectResourcesRequest(input.projectId, (id) => at`/api/storage/${id}/public-url?path=${input.path}`),
  },
  blink_storage_move: {
    description: "Move or rename a file, move a whole folder, or change who can read them. A public file's link is its path, so the old link stops working and saved links have to change. The answer says where each file is now.",
    inputSchema: z.strictObject({
      projectId, path: z.string().describe('A file, or a folder ending in /'),
      folder: z.string().optional().describe('Where it goes, ending in /. "" is the top. Default: it stays in its folder'),
      name: z.string().optional().describe('New name for a file, with the ending it has. A public file gets random characters after it'),
      public: z.boolean().optional().describe('true: make public. false: make private. Left out, who can read it stays the same'), ...confirmInput,
    }),
    execute: move,
  },
  blink_storage_delete: {
    description: "Delete files, or a whole folder (a path ending in /). Deleted files can't be brought back, so it needs confirm.",
    inputSchema: z.strictObject({ projectId, path: z.string().optional(), paths: z.array(z.string()).optional().describe('Several at once'), ...confirmInput }),
    execute: remove,
  },
}
