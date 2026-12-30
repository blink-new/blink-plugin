import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, resolve } from 'node:path'
import { ToolRefusal } from './api.js'

// Files of the user's computer that go into an AI call, and files that come out of one.

type Kind = 'image' | 'audio' | 'video' | 'pdf'
interface Media { type: string; kind: Kind }

const starts = (bytes: Buffer, text: string, at = 0) => bytes.toString('latin1', at, at + text.length) === text
const MAGIC: [(bytes: Buffer) => boolean, string, Kind][] = [
  [(b) => starts(b, '\x89PNG'), 'image/png', 'image'], [(b) => starts(b, '\xff\xd8\xff'), 'image/jpeg', 'image'], [(b) => starts(b, 'GIF8'), 'image/gif', 'image'],
  [(b) => starts(b, 'RIFF') && starts(b, 'WEBP', 8), 'image/webp', 'image'], [(b) => starts(b, '%PDF'), 'application/pdf', 'pdf'],
  [(b) => starts(b, 'RIFF') && starts(b, 'WAVE', 8), 'audio/wav', 'audio'], [(b) => starts(b, 'ID3') || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0), 'audio/mpeg', 'audio'],
  [(b) => starts(b, 'OggS'), 'audio/ogg', 'audio'], [(b) => starts(b, 'fLaC'), 'audio/flac', 'audio'], [(b) => starts(b, 'ftypM4A', 4), 'audio/mp4', 'audio'],
  [(b) => starts(b, 'ftypheic', 4) || starts(b, 'ftypmif1', 4), 'image/heic', 'image'], [(b) => starts(b, 'ftyp', 4), 'video/mp4', 'video'], [(b) => starts(b, '\x1aE\xdf\xa3'), 'video/webm', 'video'],
]

const isLink = (source: string) => /^(?:https?:\/\/|data:)/i.test(source)

/**
 * A picture, recording, video or PDF on this computer, by what its bytes say. Anything else is refused: a text an agent was
 * talked into naming (a key, a .env) must not travel to a model as "a file".
 */
export function readMedia(path: string, kinds: Kind[]): Media & { bytes: Buffer; name: string } {
  const full = resolve(path)
  if (!existsSync(full)) throw new ToolRefusal('FILE_NOT_FOUND', `There is no file ${full}.`, 'Give the full path of a file on this computer, or an https link.')
  const bytes = readFileSync(full)
  const found = MAGIC.find(([is]) => is(bytes))
  if (!found || !kinds.includes(found[2])) throw new ToolRefusal('FILE_KIND', `${full} is not ${kinds.join(' or ')}.`, 'Only pictures, recordings, videos and PDFs are read from this computer. Pass text as text.')
  return { bytes, type: found[1], kind: found[2], name: basename(full) }
}

/** A link stays one; a file becomes a data URL. */
export function asUrl(source: string, kinds: Kind[]): string {
  if (isLink(source)) return source
  const { bytes, type } = readMedia(source, kinds)
  return `data:${type};base64,${bytes.toString('base64')}`
}

const LINK_KINDS: [RegExp, Kind][] = [[/\.pdf$/i, 'pdf'], [/\.(?:mp4|mov|webm)$/i, 'video'], [/\.(?:mp3|wav|m4a|ogg|flac)$/i, 'audio']]
export function kindOf(source: string): Kind {
  if (!isLink(source)) return readMedia(source, ['image', 'audio', 'video', 'pdf']).kind
  const path = source.startsWith('data:') ? '' : new URL(source).pathname
  return LINK_KINDS.find(([ending]) => ending.test(path))?.[1] ?? 'image'
}

/** One file as a part of a chat message. */
export function chatPart(source: string): Record<string, unknown> {
  const kind = kindOf(source)
  if (kind === 'image') return { type: 'image_url', image_url: { url: asUrl(source, ['image']) } }
  if (kind === 'video') return { type: 'video_url', video_url: { url: asUrl(source, ['video']) } }
  if (kind === 'pdf') return { type: 'file', file: { filename: basename(source), file_data: asUrl(source, ['pdf']) } }
  if (isLink(source)) throw new ToolRefusal('FILE_KIND', 'Sound goes to a text model as a file on this computer, not as a link.', 'Use blink_ai_transcribe with the link and send the text.')
  const { bytes, type } = readMedia(source, ['audio'])
  return { type: 'input_audio', input_audio: { data: bytes.toString('base64'), format: type === 'audio/mpeg' ? 'mp3' : type.split('/')[1] } }
}

/** Endings a tool here may write. None of them is a file a shell or an app reads its settings from. */
const WRITABLE = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.mp4', '.mov', '.webm', '.mp3', '.wav', '.opus', '.ogg', '.aac', '.flac', '.pcm', '.srt', '.vtt', '.txt', '.json', '.jsonl', '.csv'])

/** Where it will be saved. Asked before the call that costs money, so a wrong path costs nothing. */
export function placeFor(path: string | undefined, overwrite = false): string | undefined {
  if (!path) return undefined
  const full = resolve(path)
  if (!WRITABLE.has(extname(full).toLowerCase())) throw new ToolRefusal('FILE_ENDING', `${full} can't be saved: its ending is not one of ${[...WRITABLE].join(', ')}.`, 'Give saveTo such an ending.')
  if (existsSync(full) && !overwrite) throw new ToolRefusal('FILE_EXISTS', `${full} is there already. Nothing was sent.`, 'Choose another path, or pass overwrite: true if the file may be replaced.')
  return full
}

/** `out.png`, or `out-1.png`, `out-2.png` for several. */
export function numbered(path: string, index: number, count: number): string {
  if (count === 1) return path
  const ending = extname(path)
  return `${path.slice(0, path.length - ending.length)}-${index + 1}${ending}`
}

export function save(path: string, content: Buffer | string): string {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content)
  return path
}

/** What a link leads to. The link itself is the right to read it, so no key goes along. */
export async function saveLink(url: string, path: string): Promise<string> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`It was made, but could not be downloaded (HTTP ${res.status}). Its link: ${url}`)
  return save(path, Buffer.from(await res.arrayBuffer()))
}
