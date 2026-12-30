import { readFile } from 'node:fs/promises'
import { basename, extname } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { ApiError, projectResourcesRequest, ToolRefusal } from './api.js'
import { fileToSend } from './project-folder.js'
import { at } from '../shared/api-path.js'

// A project's knowledge base on core.blink.new. The CLI's src/lib/rag-api.ts does the same.

export interface Collection { id: string; name: string; document_count?: number }
export interface Document { id: string; collection_id: string; filename: string; status: 'pending' | 'processing' | 'ready' | 'error'; error_message?: string | null }

type Opts = Parameters<typeof projectResourcesRequest>[2]
const ask = (projectId: string, what: string, opts?: Opts) => projectResourcesRequest(projectId, (id) => at`/api/rag/${id}/` + what, opts) as Promise<any>

export async function findCollection(projectId: string, asked: string): Promise<Collection> {
  const all: Collection[] = (await ask(projectId, 'collections')).collections ?? [], found = all.filter((c) => c.id === asked || c.name === asked)
  if (found.length === 1) return found[0]
  throw new ToolRefusal(found.length ? 'SEVERAL_COLLECTIONS' : 'NOT_FOUND', found.length ? `Several collections are called ${asked}.` : `There is no collection ${asked}. Nothing was changed.`, all.length ? `Name one of: ${all.map((c) => `${c.name} (${c.id})`).join(', ')}` : 'Make one with blink_rag_collection_create.')
}
export const createCollection = (projectId: string, name: string, description?: string) => ask(projectId, 'collections', { body: { name, ...(description && { description }) } })
export const deleteCollection = (projectId: string, id: string) => ask(projectId, at`collections/${id}`, { method: 'DELETE' })
export const getDocument = (projectId: string, id: string): Promise<Document> => ask(projectId, at`documents/${id}`)
export const deleteDocument = (projectId: string, id: string) => ask(projectId, at`documents/${id}`, { method: 'DELETE' })
export const listDocuments = (projectId: string, filter: Record<string, string | number | undefined>): Promise<{ documents: Document[]; next_offset?: number }> => {
  const query = new URLSearchParams(Object.entries(filter).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)])).toString()
  return ask(projectId, `documents${query && `?${query}`}`)
}

const TYPES: Record<string, string> = { pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', doc: 'application/msword', html: 'text/html', htm: 'text/html' }

export interface UploadInput { file?: string; content?: string; name?: string }
export async function documentFrom({ file, content, name }: UploadInput): Promise<{ filename: string } & Record<string, unknown>> {
  if ((file === undefined) === (content === undefined)) throw new ToolRefusal('FILE_NEEDED', 'Nothing was uploaded.', 'Give either file, a path in the project, or content, the text.')
  if (content !== undefined) return { filename: name ?? 'document.md', content }
  const bytes = await readFile(await fileToSend(file!)), filename = name ?? basename(file!), type = TYPES[extname(file!).slice(1).toLowerCase()]
  if (type) return { filename, file: { data: bytes.toString('base64'), content_type: type } }
  if (bytes.includes(0)) throw new ToolRefusal('NOT_TEXT', `${file} is not text. Nothing was uploaded.`, 'A knowledge base takes text, Markdown, HTML, JSON, CSV, PDF and Word files.')
  return { filename, content: bytes.toString('utf-8') }
}

/** The same text is no second document: `unchanged`, with the one that holds it. */
export async function upload(projectId: string, collectionId: string, document: object): Promise<{ id: string; status: string; unchanged?: true }> {
  try { return await ask(projectId, 'documents', { body: { collection_id: collectionId, ...document } }) } catch (error) {
    const there = error instanceof ApiError && error.status === 409 ? error.body?.existing_id : undefined
    if (typeof there !== 'string') throw error
    return { id: there, status: 'ready', unchanged: true }
  }
}

export async function waitUntilRead(projectId: string, id: string, seconds: number, pause = 2_000): Promise<Document> {
  for (const until = Date.now() + seconds * 1000; ; await sleep(pause)) {
    const doc = await getDocument(projectId, id)
    if (doc.status === 'ready' || doc.status === 'error' || Date.now() > until) return doc
  }
}

/** Earlier documents of the same file, of which only `keep` stays. */
export async function deleteOthers(projectId: string, collectionId: string, filename: string, keep: string): Promise<number> {
  const old: string[] = []
  for (let offset: number | undefined = 0; offset !== undefined;) {
    const page = await listDocuments(projectId, { collection_id: collectionId, filename, offset })
    // A server that doesn't know the filter answers with everybody's documents.
    old.push(...page.documents.filter((d) => d.filename === filename && d.collection_id === collectionId && d.id !== keep).map((d) => d.id))
    offset = page.next_offset
  }
  for (const id of old) await deleteDocument(projectId, id)
  return old.length
}
