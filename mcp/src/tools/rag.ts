import { z } from 'zod'
import { projectResourcesRequest } from '../lib/api.js'
import { confirmed, confirmInput } from '../lib/confirm.js'
import { at } from '../shared/api-path.js'
import { createCollection, deleteCollection, deleteDocument, deleteOthers, documentFrom, findCollection, getDocument, listDocuments, upload, waitUntilRead, type UploadInput } from '../lib/rag.js'

const projectId = z.string()
const collection = z.string().describe('Collection name or id, from blink_rag_collections')
/** A client gives up on a call after a minute or so. */
const SECONDS = 45

async function add({ projectId, collection, replace, ...input }: UploadInput & { projectId: string; collection: string; replace?: boolean }) {
  const document = await documentFrom(input), { id: into } = await findCollection(projectId, collection)
  const made = await upload(projectId, into, document), doc = await waitUntilRead(projectId, made.id, SECONDS)
  const { status } = doc, about = { id: made.id, filename: document.filename, status, ...(made.unchanged && { unchanged: true }) }
  if (status === 'error') return { ...about, reason: doc.error_message, note: 'Blink could not read it, so no search finds it. Earlier versions stay.' }
  if (status !== 'ready') return { ...about, next: `Blink is still reading it. Look again with blink_rag_documents.${replace ? ' Earlier versions stay until you call this tool again with the same input.' : ''}` }
  return { ...about, ...(replace && { earlier_versions_deleted: await deleteOthers(projectId, into, document.filename, made.id) }) }
}

export const ragTools = {
  blink_rag_search: {
    description: 'Search the knowledge base using semantic search',
    inputSchema: z.strictObject({
      projectId: z.string(),
      collection: z.string().describe('Collection name, from blink_rag_collections'),
      query: z.string(),
      limit: z.number().min(1).max(50).optional().default(5),
      ai: z.boolean().optional().describe('Use AI to generate an answer from results'),
    }),
    execute: async (input: { projectId: string; collection: string; query: string; limit?: number; ai?: boolean }) => {
      const path = input.ai ? 'ai-search' : 'search'
      return projectResourcesRequest(input.projectId, (id) => at`/api/rag/${id}/${path}`, {
        body: { collection_name: input.collection, query: input.query, [input.ai ? 'max_context_chunks' : 'max_results']: input.limit ?? 5 },
      })
    },
  },
  blink_rag_collections: {
    description: 'List knowledge base collections',
    inputSchema: z.strictObject({ projectId: z.string() }),
    execute: async ({ projectId }: { projectId: string }) =>
      projectResourcesRequest(projectId, (id) => at`/api/rag/${id}/collections`),
  },
  blink_rag_collection_create: {
    description: 'Make a knowledge base collection that every user of the app can search',
    inputSchema: z.strictObject({ projectId, name: z.string().describe('Letters, numbers, - and _, starting with a letter'), description: z.string().optional() }),
    execute: async (input: { projectId: string; name: string; description?: string }) => createCollection(input.projectId, input.name, input.description),
  },
  blink_rag_documents: {
    description: 'List the documents of a knowledge base, newest first, each with its state: pending, processing, ready (can be found) or error',
    inputSchema: z.strictObject({ projectId, collection: collection.optional(), status: z.enum(['pending', 'processing', 'ready', 'error']).optional(), limit: z.number().int().min(1).max(100).optional(), offset: z.number().int().min(0).optional().describe('next_offset of the answer before') }),
    execute: async ({ projectId, collection, ...filter }: { projectId: string; collection?: string; status?: string; limit?: number; offset?: number }) =>
      listDocuments(projectId, { ...filter, collection_id: collection && (await findCollection(projectId, collection)).id }),
  },
  blink_rag_upload: {
    description: 'Add a document to a knowledge base and wait until it can be found: a text, Markdown, HTML, JSON, CSV, PDF or Word file of the project, or text. The same text twice is no second document. replace: true then deletes earlier documents of the same file name.',
    inputSchema: z.strictObject({ projectId, collection, file: z.string().optional().describe('Path of the file in the project'), content: z.string().optional().describe('The text, instead of file'), name: z.string().optional().describe('File name to store it under. Give one with content'), replace: z.boolean().optional() }),
    execute: add,
  },
  blink_rag_document_delete: {
    description: 'Delete a document, so no search finds it any more',
    inputSchema: z.strictObject({ projectId, documentId: z.string(), ...confirmInput }),
    execute: async (input: { projectId: string; documentId: string; confirm?: boolean }) => {
      const doc = await getDocument(input.projectId, input.documentId)
      confirmed(`This deletes ${doc.filename} from the knowledge base.`, input)
      await deleteDocument(input.projectId, input.documentId)
      return { deleted: input.documentId }
    },
  },
  blink_rag_collection_delete: {
    description: 'Delete a collection with every document in it',
    inputSchema: z.strictObject({ projectId, collection, ...confirmInput }),
    execute: async (input: { projectId: string; collection: string; confirm?: boolean }) => {
      const found = await findCollection(input.projectId, input.collection)
      const holds = found.document_count ?? 0
      confirmed(`This deletes the collection ${found.name}${holds ? ` with its ${holds === 1 ? 'document' : `${holds} documents`}` : ''}. It can't be brought back.`, input)
      await deleteCollection(input.projectId, found.id)
      return { deleted: found.id }
    },
  },
}
