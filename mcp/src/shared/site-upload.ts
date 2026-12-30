import { zipSync } from 'fflate'
import type { BuildFile } from './build-folder.js'
import { at } from './api-path.js'

/** A request to blink.new, with the caller's own key and errors. */
export type SendToBlink = (path: string, opts: { method?: string; body?: unknown }) => Promise<any>

export interface DeployLabel { production: boolean; name?: string; git?: { commit: string; branch?: string } }

/** Blink refuses a request body over about 4.5 MB, so leave room around the base64 files. */
const INLINE_BODY_LIMIT = 4_000_000

const ALREADY_COMPRESSED = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'woff', 'woff2', 'mp3', 'mp4', 'webm', 'zip', 'gz', 'br', 'pdf',
])

const extension = (path: string) => path.split('.').pop()?.toLowerCase() ?? ''
const megabytes = (bytes: number) => (bytes / 1024 / 1024).toFixed(1)

/** Size of the `{ files }` body: base64 inflates every file by a third. */
function inlineBodySize(files: BuildFile[]): number {
  return files.reduce((sum, f) => sum + Math.ceil(f.data.length / 3) * 4 + Buffer.byteLength(f.path) + 80, 0)
}

/** Zip the build folder. Files that are already compressed are stored, not deflated twice. */
function zipBuild(files: BuildFile[]): Uint8Array {
  const entries: Record<string, [Uint8Array, { level: 0 | 6 }]> = {}
  for (const f of files) {
    const level = ALREADY_COMPRESSED.has(extension(f.path)) ? 0 : 6
    entries[f.path.replace(/\\/g, '/')] = [f.data, { level }]
  }
  return zipSync(entries)
}

interface UploadSlot {
  upload_id: string
  upload_url: string
  content_type: string
  max_archive_bytes: number
  max_total_bytes: number
  max_file_bytes: number
  max_files: number
}

async function requestUploadSlot(send: SendToBlink, projectId: string): Promise<UploadSlot> {
  try {
    return await send(at`/api/project/${projectId}/deploy/upload-url`, { method: 'POST', body: {} })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    // A missing route answers a bare "HTTP 404"; a real one names what was not found.
    if (!message.startsWith('HTTP 404')) throw error
    throw new Error(`${message}. This Blink server cannot take a build this large yet.`)
  }
}

/** The first request to a host other than Blink's, so say which host a firewall or proxy blocked. */
async function putArchive(slot: UploadSlot, zip: Uint8Array): Promise<Response> {
  try {
    return await fetch(slot.upload_url, {
      method: 'PUT',
      headers: { 'Content-Type': slot.content_type, 'x-goog-content-length-range': `0,${slot.max_archive_bytes}` },
      body: zip as BodyInit,
    })
  } catch (error) {
    const inner = error instanceof Error ? (error.cause as (Error & { code?: string }) | undefined) : undefined
    const cause = inner?.message || inner?.code || (error instanceof Error ? error.message : String(error))
    throw new Error(`Could not reach the upload host ${new URL(slot.upload_url).host}: ${cause}. Check your network, firewall or proxy.`)
  }
}

/** Fail before zipping or uploading anything, so a build Blink will refuse costs no upload. */
function assertWithinLimits(files: BuildFile[], slot: UploadSlot): void {
  const total = files.reduce((sum, f) => sum + f.data.length, 0)
  const largest = files.reduce((max, f) => (f.data.length > max.data.length ? f : max), files[0])
  if (files.length > slot.max_files) throw new Error(`The build has ${files.length} files; Blink accepts up to ${slot.max_files}.`)
  if (total > slot.max_total_bytes) throw new Error(`The build is ${megabytes(total)} MB; Blink accepts up to ${megabytes(slot.max_total_bytes)} MB.`)
  if (largest.data.length > slot.max_file_bytes) {
    throw new Error(`${largest.path} is ${megabytes(largest.data.length)} MB; Blink accepts files up to ${megabytes(slot.max_file_bytes)} MB.`)
  }
}

/** The zip is sent straight to storage, never through Blink's API, so it has no 4.5 MB limit. */
async function uploadBuildArchive(send: SendToBlink, projectId: string, files: BuildFile[]): Promise<string> {
  const slot = await requestUploadSlot(send, projectId)
  assertWithinLimits(files, slot)
  const zip = zipBuild(files)
  if (zip.length > slot.max_archive_bytes) {
    throw new Error(`The zipped build is ${megabytes(zip.length)} MB; Blink accepts up to ${megabytes(slot.max_archive_bytes)} MB.`)
  }
  const res = await putArchive(slot, zip)
  if (!res.ok) throw new Error(`Uploading the build failed (HTTP ${res.status}). Run the deploy again.`)
  return slot.upload_id
}

const MIME_TYPES: Record<string, string> = {
  html: 'text/html', css: 'text/css', js: 'application/javascript',
  json: 'application/json', png: 'image/png', jpg: 'image/jpeg',
  jpeg: 'image/jpeg', svg: 'image/svg+xml', ico: 'image/x-icon',
  woff: 'font/woff', woff2: 'font/woff2', webp: 'image/webp',
  txt: 'text/plain', xml: 'application/xml', webmanifest: 'application/manifest+json',
}

const toInlineFiles = (files: BuildFile[]) => files.map(({ path, data }) => ({
  path, content: data.toString('base64'), mimeType: MIME_TYPES[extension(path)] ?? 'application/octet-stream',
}))

/** A small build goes in the request; a larger one is zipped and uploaded first, then referenced. */
export async function sendBuild(send: SendToBlink, projectId: string, files: BuildFile[], label: DeployLabel): Promise<any> {
  const deployPath = at`/api/project/${projectId}/deploy`
  if (inlineBodySize(files) <= INLINE_BODY_LIMIT) return send(deployPath, { body: { files: toInlineFiles(files), ...label } })
  const uploadId = await uploadBuildArchive(send, projectId, files)
  return send(deployPath, { body: { upload_id: uploadId, ...label } })
}
