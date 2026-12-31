import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, extname } from 'node:path'
import { at } from '../shared/api-path.js'
import { projectCredentialHeader, projectResourcesRequest, ToolRefusal } from './api.js'
import { fileToSend, fileToWrite } from './project-folder.js'

// A project's files on core.blink.new. Storage has no folders, only paths, so a folder is every file below it.

export interface StoredFile { path: string; size: number }
interface Entry { name: string; metadata?: { size?: number; mimetype?: string } }

/** The most one request changes, and the most one page of a list holds. */
const BATCH = 100, PAGE = 1000
const MAX_UPLOAD_BYTES = 50 * 1024 * 1024
export const PRIVATE = '_private/'

const ask = (projectId: string, what: string, opts?: Parameters<typeof projectResourcesRequest>[2]) => projectResourcesRequest(projectId, (id) => at`/api/storage/${id}/` + what, opts) as Promise<any>

/** A stored path never starts with a slash. */
export const storedPath = (path: string) => path.replace(/^\/+/, '')
export const isFolder = (path: string) => path === '' || path.endsWith('/')
export const isPrivate = (path: string) => path.startsWith(PRIVATE)
export const parentOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1)
/** The same folder on the other side: `a/` and `_private/a/`. */
export const folderFor = (folder: string, isPublic: boolean) => (isPublic ? folder.replace(PRIVATE, '') : isPrivate(folder) ? folder : `${PRIVATE}${folder}`)

export interface ListInput { prefix?: string; recursive?: boolean; limit?: number; page?: string }
export function listFiles(projectId: string, { prefix, recursive, limit, page }: ListInput) {
  const params = new URLSearchParams()
  if (prefix) params.set('path', storedPath(prefix))
  if (recursive) params.set('recursive', 'true')
  if (limit) params.set('limit', String(limit))
  if (recursive || limit || page) params.set('page_token', page ?? '')
  return ask(projectId, `list?${params}`)
}

/** A recursive list of the top leaves the private files out, so an empty one looks like a project without files. */
export async function listForUser(projectId: string, input: ListInput) {
  if (!input.recursive || storedPath(input.prefix ?? '') || input.page) return listFiles(projectId, input)
  const [reply, left] = await Promise.all([listFiles(projectId, input), listFiles(projectId, { prefix: PRIVATE, recursive: true, limit: 1 }).then(({ data }) => !!data?.length, () => false)])
  return left ? { ...reply, notice: `This project has private files, which are not in this list. Ask with prefix: "${PRIVATE}".` } : reply
}

/** Every file below a folder, in folders inside it too. */
export async function filesBelow(projectId: string, folder: string): Promise<StoredFile[]> {
  if (!folder) throw new ToolRefusal('FOLDER_NEEDED', 'All files of a project at once can\'t be changed. Nothing was changed.', 'Name a folder.')
  const found: StoredFile[] = []
  let page: string | undefined
  do {
    const reply: { data?: Entry[]; next_page_token?: string } = await listFiles(projectId, { prefix: folder, recursive: true, limit: PAGE, page })
    found.push(...(reply.data ?? []).filter((f) => !f.name.endsWith('/')).map((f) => ({ path: `${folder}${f.name}`, size: f.metadata?.size ?? 0 })))
    page = reply.next_page_token
  } while (page)
  return found
}

async function inBatches<T>(items: T[], done: string, send: (batch: T[]) => Promise<void>): Promise<void> {
  for (let at = 0; at < items.length; at += BATCH) {
    try { await send(items.slice(at, at + BATCH)) } catch (error) {
      if (at && error instanceof Error) error.message += ` ${at} of ${items.length} files were ${done} before that. The same call again does the rest.`
      throw error
    }
  }
}

export async function removeFiles(projectId: string, paths: string[]): Promise<{ deleted: number; failed: string[] }> {
  let deleted = 0
  const failed: string[] = []
  await inBatches(paths, 'deleted', async (batch) => {
    const reply: { data?: unknown[]; failed?: string[] } = await ask(projectId, 'remove', { method: 'DELETE', body: { paths: batch } })
    deleted += reply.data?.length ?? 0
    failed.push(...(reply.failed ?? []))
  })
  return { deleted, failed }
}

export interface Move { path: string; folder: string; name?: string }
export interface Moved { moved: number; files: { from: string; to: string }[]; failed: { path: string; code: string; message: string }[] }
/** Blink makes the stored names. `isPublic` changes who can read the files; without it a move never does. */
export async function moveFiles(projectId: string, moves: Move[], isPublic?: boolean): Promise<Moved> {
  const all: Moved = { moved: 0, files: [], failed: [] }
  await inBatches(moves, 'moved', async (batch) => {
    const { data } = await ask(projectId, 'move', { body: { moves: batch, ...(isPublic !== undefined && { public: isPublic }) } }) as { data: { files: { fromPath: string; toPath: string }[]; failed: { fromPath: string; code: string; message: string }[] } }
    all.moved += data.files.length
    all.files.push(...data.files.map((f) => ({ from: f.fromPath, to: f.toPath })))
    all.failed.push(...data.failed.map(({ fromPath, code, message }) => ({ path: fromPath, code, message })))
  })
  return all
}

// Core stores the part's own type; a file sent without one is downloaded by a browser instead of shown.
const TYPES: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', avif: 'image/avif', ico: 'image/x-icon', heic: 'image/heic',
  pdf: 'application/pdf', mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4',
  json: 'application/json', txt: 'text/plain', csv: 'text/csv', md: 'text/markdown', zip: 'application/zip', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript', xml: 'application/xml',
  woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf',
}

export const typeOfFile = (name: string): string => TYPES[extname(name).slice(1).toLowerCase()] ?? 'application/octet-stream'

export interface UploadInput { file?: string; content?: string; name?: string; folder?: string; public: boolean }
async function bytesOf({ file, content }: UploadInput): Promise<Uint8Array<ArrayBuffer>> {
  if ((file === undefined) === (content === undefined)) throw new ToolRefusal('FILE_NEEDED', 'Nothing was uploaded.', 'Give either file, a path on this computer, or content, the text of the file.')
  if (content !== undefined) return new TextEncoder().encode(content)
  // It can become public, so only a file of the project goes out, never a key or a login from elsewhere on this computer.
  const path = await fileToSend(file as string), { size } = await stat(path)
  if (size > MAX_UPLOAD_BYTES) throw new ToolRefusal('FILE_TOO_LARGE', `${file} is ${(size / 1024 / 1024).toFixed(0)} MB. A file can be up to 50 MB. Nothing was uploaded.`, 'Send a smaller file.')
  return new Uint8Array(await readFile(path))
}

export async function uploadFile(projectId: string, input: UploadInput) {
  const bytes = await bytesOf(input), name = basename(input.name ?? input.file ?? 'file.txt')
  const form = new FormData()
  form.append('file', new Blob([bytes], { type: typeOfFile(name) }), name)
  form.append('public', String(input.public))
  const folder = storedPath(input.folder ?? '').replace(/\/+$/, '')
  if (folder) form.append('path', folder)
  const { data } = await ask(projectId, 'upload', { form }) as { data: { path: string; visibility: string; publicUrl: string; expiresAt?: string } }
  return { path: data.path, visibility: data.visibility, url: data.publicUrl, bytes: bytes.length, ...(data.expiresAt && { url_expires_at: data.expiresAt }) }
}

export async function downloadFile(projectId: string, input: { path: string; saveTo: string; replace?: boolean }) {
  const saveTo = await fileToWrite(input.saveTo, { replace: input.replace })
  const { data } = await ask(projectId, `download?path=${encodeURIComponent(storedPath(input.path))}`) as { data: { downloadUrl: string; size?: number; contentType?: string } }
  // The link of a file is on the storage provider, which gets no key, or on Blink itself, which asks for it.
  const res = await fetch(data.downloadUrl, { headers: await projectCredentialHeader(projectId, data.downloadUrl) })
  if (!res.ok) throw new Error(`The download failed: HTTP ${res.status}. Nothing was saved.`)
  const bytes = new Uint8Array(await res.arrayBuffer())
  if (typeof data.size === 'number' && bytes.length !== data.size) throw new Error(`Only ${bytes.length} of ${data.size} bytes came. Nothing was saved; call the tool again.`)
  await mkdir(dirname(saveTo), { recursive: true })
  await writeFile(saveTo, bytes, { flag: input.replace ? 'w' : 'wx' })
  return { path: input.path, saved_to: saveTo, bytes: bytes.length, type: data.contentType }
}
