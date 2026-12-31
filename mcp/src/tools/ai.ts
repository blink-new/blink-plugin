import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { ApiError, resourcesFetch, resourcesRequest, ToolRefusal } from '../lib/api.js'
import { asUrl, chatPart, kindOf, numbered, placeFor, readMedia, save, saveLink } from '../lib/media.js'
import { at } from '../shared/api-path.js'

// Calling models. Finding one, what calls cost, batches and presets are in ai-gateway.ts.

type Reply = Record<string, any>
const given = (body: Reply): Reply => Object.fromEntries(Object.entries(body).filter(([, value]) => value !== undefined))

/** What every answer says it cost, in one place. */
export const paid = (reply: Reply) => given({ cost_usd: reply.usage?.cost, paid_with: reply.usage?.paid_with, notice: reply.usage?.notice, call_id: reply.generation_id })
const DAY_LINK = 'The links open for 24 hours. Save the files with saveTo before you use them in an app.'

const modelInput = (kind: string) => z.string().optional().describe(`Model id. Find one with blink_ai_models, type "${kind}"`)
const saveInput = {
  saveTo: z.string().optional().describe('Path in the project to save the file to, such as public/hero.png'),
  replace: z.boolean().optional().describe('true: saveTo may replace a file that is there'),
}

const messageInput = z.strictObject({ role: z.enum(['system', 'user', 'assistant', 'tool']), content: z.any().optional(), tool_calls: z.array(z.any()).optional(), tool_call_id: z.string().optional() })
const textInput = z.strictObject({
  prompt: z.string().optional().describe('What to ask. Left out only when messages end with something to answer'),
  model: modelInput('text'),
  system: z.string().optional().describe('System prompt'),
  messages: z.array(messageInput).optional().describe('The conversation so far, in OpenAI’s shape. To go on, add the answer’s message and what comes next'),
  files: z.array(z.string()).optional().describe('Pictures, PDFs, recordings or videos: full paths on this computer, or https links'),
  schema: z.record(z.string(), z.any()).optional().describe('JSON schema of the answer. The answer comes back parsed, in json'),
  tools: z.array(z.record(z.string(), z.any())).optional().describe('Functions the model may ask for, in OpenAI’s shape. It answers with tool_calls; send their results as messages with role "tool"'),
  temperature: z.number().optional(),
  maxTokens: z.number().int().optional().describe('Longest answer'),
  reasoning: z.enum(['none', 'minimal', 'low', 'medium', 'high']).optional().describe('How long it thinks'),
  webSearch: z.boolean().optional().describe('Search the web first'),
  fallbackModels: z.array(z.string()).optional().describe('Models to try when the first can’t answer'),
  preset: z.string().optional().describe('Name of a saved preset (blink_ai_presets). It brings its own model unless you name one'),
  session: z.string().optional().describe('Groups calls in blink_ai_sessions'),
  tags: z.record(z.string(), z.string()).optional().describe('Your own names, to split spending by: { "team": "search" }'),
})

function parsedJson(text: unknown): unknown {
  try { return typeof text === 'string' ? JSON.parse(text) : undefined } catch { return undefined }
}

async function text(input: z.infer<typeof textInput>) {
  const files = (input.files ?? []).map(chatPart)
  const said = files.length ? [{ role: 'user', content: [...files, ...(input.prompt ? [{ type: 'text', text: input.prompt }] : [])] }] : input.prompt ? [{ role: 'user', content: input.prompt }] : []
  const messages = [...(input.system ? [{ role: 'system', content: input.system }] : []), ...(input.messages ?? []), ...said]
  if (!messages.some((one) => one.role !== 'system')) throw new ToolRefusal('NOTHING_TO_ASK', 'There is nothing to answer.', 'Pass prompt, messages or files.')
  const reply = await resourcesRequest('/api/v1/ai/chat/completions', { body: given({
    model: input.model ?? (input.preset ? `@preset/${input.preset}` : undefined), preset: input.model ? input.preset : undefined, messages,
    temperature: input.temperature, max_tokens: input.maxTokens, reasoning: input.reasoning && { effort: input.reasoning }, tools: input.tools,
    response_format: input.schema && { type: 'json_schema', json_schema: { name: 'answer', strict: true, schema: input.schema } },
    plugins: input.webSearch ? [{ id: 'web' }] : undefined, models: input.fallbackModels, session_id: input.session, metadata: input.tags,
  }) }) as Reply
  const choice = reply.choices?.[0]
  return given({
    text: choice?.message?.content ?? '', json: input.schema && parsedJson(choice?.message?.content), tool_calls: choice?.message?.tool_calls,
    message: choice?.message?.tool_calls ? choice.message : undefined, model: reply.model, finish_reason: choice?.finish_reason, ...paid(reply),
  })
}

// ── Pictures ─────────────────────────────────────────────────────────────────

const imageOptions = {
  model: modelInput('image'),
  n: z.number().int().min(1).max(10).optional().describe('How many. Default 1'),
  size: z.string().optional().describe('1536x1024, or 1K, 2K, 4K'),
  aspect: z.string().optional().describe('1:1, 16:9, 9:16, …'),
  quality: z.string().optional().describe('low, medium or high, where the model has it'),
  background: z.enum(['transparent', 'opaque']).optional().describe('Where the model has it'),
  seed: z.number().int().optional(),
  ...saveInput,
}
interface ImageInput { prompt: string; model?: string; n?: number; size?: string; aspect?: string; quality?: string; background?: string; seed?: number; saveTo?: string; replace?: boolean }

const FORMATS: Record<string, string> = { png: 'png', jpg: 'jpeg', jpeg: 'jpeg', webp: 'webp' }

async function savedImages(data: Reply[], place: string): Promise<string[]> {
  return Promise.all(data.map((one, i) => {
    const path = numbered(place, i, data.length)
    return one.b64_json ? save(path, Buffer.from(one.b64_json, 'base64')) : saveLink(one.url, path)
  }))
}

/** A public link that stays, which only the first image route gives. It takes a prompt, a model and links, and nothing else. */
async function lastingImage(input: ImageInput, images: string[], place: string | undefined) {
  const raw = await resourcesRequest('/api/v1/ai/image', { body: given({ prompt: input.prompt, model: input.model, images: images.length ? images : undefined, n: input.n ?? 1 }) }) as Reply
  const result = raw?.result ?? raw
  return place ? { files: await savedImages(result.data ?? [], place), ...result } : result
}

async function draw(input: ImageInput, images: string[] = []) {
  const place = await placeFor(input.saveTo, input.replace)
  for (let i = 0; place && i < (input.n ?? 1); i++) await placeFor(numbered(place, i, input.n ?? 1), input.replace)
  const plain = [input.size, input.aspect, input.quality, input.background, input.seed].every((value) => value === undefined)
  if (plain && images.every((one) => /^https:/i.test(one))) return lastingImage(input, images, place)
  const reply = await resourcesRequest(images.length ? '/api/v1/ai/images/edits' : '/api/v1/ai/images/generations', { body: given({
    model: input.model, prompt: input.prompt, n: input.n, size: input.size, aspect_ratio: input.aspect, quality: input.quality, background: input.background, seed: input.seed,
    images: images.length ? images.map((one) => asUrl(one, ['image'])) : undefined, output_format: place && FORMATS[place.split('.').pop()!.toLowerCase()], response_format: place ? 'b64_json' : 'url',
  }) }) as Reply
  const about = { model: reply.model, warnings: reply.warnings, ...paid(reply) }
  return given(place ? { files: await savedImages(reply.data, place), ...about } : { data: reply.data, next: DAY_LINK, ...about })
}

// ── Videos ───────────────────────────────────────────────────────────────────

const MOST_WAIT_MS = 45_000
const LOOK_EVERY_MS = 5_000
const pause = () => new Promise((done) => setTimeout(done, LOOK_EVERY_MS))

/** Clients end a tool call after a minute, and a video takes longer: this waits for a while and then says how to go on. */
export async function followVideo(id: string, wait: boolean, place?: string) {
  const until = Date.now() + (wait ? MOST_WAIT_MS : 0)
  for (;;) {
    const job = await resourcesRequest(at`/api/v1/ai/videos/${id}`) as Reply
    if (job.status === 'completed') return finished(job, place)
    if (job.status === 'failed' || job.status === 'expired') throw new ApiError(422, `The video could not be made: ${job.error ?? job.status}. Nothing was charged.`, { code: 'VIDEO_FAILED', message: job.error })
    if (Date.now() + LOOK_EVERY_MS > until) return { id, status: job.status, model: job.model, next: `It is still being made and goes on by itself. Call blink_ai_video_status with id "${id}"${place ? ' and the same saveTo' : ''}. Never start it again: that makes and charges a second one.` }
    await pause()
  }
}

async function finished(job: Reply, place: string | undefined) {
  const links: string[] = job.urls ?? []
  const about = { id: job.id, status: job.status, model: job.model, duration: job.duration, warnings: job.warnings, ...paid(job) }
  if (place) return given({ files: await Promise.all(links.map((url, i) => saveLink(url, numbered(place, i, links.length)))), ...about })
  return given({ urls: links, next: DAY_LINK, ...about })
}

const videoOptions = {
  model: modelInput('video'),
  duration: z.string().optional().describe('Seconds, such as 5s. What a model can: blink_ai_models with its id'),
  aspect: z.string().optional().describe('16:9, 9:16 or 1:1'),
  resolution: z.string().optional().describe('480p, 720p, 1080p or 4k'),
  audio: z.boolean().optional().describe('With sound, where the model has it'),
  ...saveInput,
}
interface VideoInput { prompt?: string; model?: string; duration?: string; aspect?: string; resolution?: string; audio?: boolean; saveTo?: string; replace?: boolean }
interface Sources { firstFrame?: string; lastFrame?: string; references?: string[]; editVideo?: string; extendVideo?: string }

const referencePart = (source: string) => { const kind = kindOf(source); return { type: `${kind}_url`, [`${kind}_url`]: { url: asUrl(source, ['image', 'video', 'audio']) } } }
/** The id of a video made here, and not a link or a file. */
const isJob = (source: string) => !/[/.\\]/.test(source)

async function film(input: VideoInput, { firstFrame, lastFrame, references = [], editVideo, extendVideo }: Sources = {}) {
  const place = await placeFor(input.saveTo, input.replace)
  const source = editVideo ?? extendVideo
  const frames = ([['first_frame', firstFrame], ['last_frame', lastFrame]] as const).flatMap(([frame_type, file]) => (file ? [{ frame_type, image_url: { url: asUrl(file, ['image']) } }] : []))
  const parts = [...references, ...(source && !isJob(source) ? [source] : [])].map(referencePart)
  const job = await resourcesRequest('/api/v1/ai/videos', { headers: { 'Idempotency-Key': randomUUID() }, body: given({
    model: input.model, prompt: input.prompt, duration: input.duration, aspect_ratio: input.aspect, resolution: input.resolution, generate_audio: input.audio,
    task: editVideo ? 'edit' : extendVideo ? 'extend' : undefined, previous_job_id: source && isJob(source) ? source : undefined,
    frame_images: frames.length ? frames : undefined, input_references: parts.length ? parts : undefined,
  }) }) as Reply
  return followVideo(job.id, true, place)
}

// ── Sound ────────────────────────────────────────────────────────────────────

const speechInput = z.strictObject({
  text: z.string().describe('What to say; for music and sound effects, what it should sound like'),
  voice: z.string().optional().describe('A voice of the model, e.g. alloy, nova, shimmer'),
  model: modelInput('speech'),
  instructions: z.string().optional().describe('How to say it, where the model listens to that'),
  speed: z.number().min(0.25).max(4).optional(),
  duration: z.number().optional().describe('Seconds, for music and sound effects'),
  ...saveInput,
})
const SOUNDS = ['mp3', 'wav', 'opus', 'aac', 'flac', 'pcm']

async function speak(input: z.infer<typeof speechInput>) {
  const place = await placeFor(input.saveTo, input.replace)
  const format = SOUNDS.find((one) => place?.toLowerCase().endsWith(`.${one}`)) ?? 'mp3'
  const res = await resourcesFetch('/api/v1/ai/audio/speech', { body: given({
    model: input.model ?? 'tts-1', input: input.text, voice: input.voice ?? (input.model ? undefined : 'alloy'), instructions: input.instructions, speed: input.speed, duration: input.duration,
    response_format: format, output_delivery: place ? undefined : 'url',
  }) })
  if (!place) { const { url, media_type, ...reply } = await res.json() as Reply; return given({ url, media_type, next: DAY_LINK, warnings: reply.warnings, ...paid(reply) }) }
  const cost = res.headers.get('x-cost')
  return given({ file: save(place, Buffer.from(await res.arrayBuffer())), cost_usd: cost === null ? undefined : Number(cost), paid_with: res.headers.get('x-paid-with') ?? undefined, call_id: res.headers.get('x-generation-id') ?? undefined, warnings: res.headers.get('x-warnings') ?? undefined })
}

const transcribeInput = z.strictObject({
  url: z.string().optional().describe('Link to a recording or video'),
  file: z.string().optional().describe('Or its full path on this computer'),
  language: z.string().optional().describe('en, fr, es, … Found out by itself when left out'),
  model: modelInput('transcription'),
  speakers: z.boolean().optional().describe('Tell the speakers apart, where the model can'),
  words: z.boolean().optional().describe('With the time of every word'),
  terms: z.array(z.string()).optional().describe('Names to listen for'),
  subtitles: z.enum(['srt', 'vtt']).optional().describe('Answer as subtitles'),
  ...saveInput,
})

async function transcribe(input: z.infer<typeof transcribeInput>) {
  if (!input.url === !input.file) throw new ToolRefusal('ONE_SOURCE', 'Pass url or file, one of them.', 'url is a link, file a full path on this computer.')
  const place = await placeFor(input.saveTo, input.replace)
  const plain = input.url && !input.model && !input.speakers && !input.words && !input.terms && !input.subtitles && !place
  // The first route reads `audio_url`; a body with `url` is refused with 400.
  if (plain) return resourcesRequest('/api/v1/ai/transcribe', { body: given({ audio_url: input.url, language: input.language }) })
  const form = new FormData()
  if (input.url) form.set('source_url', input.url)
  if (input.file) { const { bytes, type, name } = readMedia(input.file, ['audio', 'video']); form.set('file', new Blob([new Uint8Array(bytes)], { type }), name) }
  if (input.model) form.set('model', input.model)
  if (input.language) form.set('language', input.language)
  if (input.speakers) form.set('diarize', 'true')
  if (input.words) form.append('timestamp_granularities[]', 'word')
  for (const term of input.terms ?? []) form.append('keyterms[]', term)
  form.set('response_format', input.subtitles ?? (input.words || input.speakers ? 'verbose_json' : 'json'))
  const res = await resourcesFetch('/api/v1/ai/audio/transcriptions', { form })
  // Subtitles are the whole answer, so what they cost is in the headers.
  const said: Reply = input.subtitles
    ? { text: await res.text(), usage: given({ cost: res.headers.has('x-cost') ? Number(res.headers.get('x-cost')) : undefined, paid_with: res.headers.get('x-paid-with') ?? undefined }) }
    : await res.json() as Reply
  return given({ ...said, ...paid(said), usage: undefined, generation_id: undefined, file: place && save(place, said.text) })
}

export const aiTools = {
  blink_ai_text: {
    description: 'Ask any text model: a prompt or a whole conversation, with pictures and PDFs, tools, or an answer in JSON by your schema. Says what it cost.',
    inputSchema: textInput,
    execute: text,
  },
  blink_ai_image: {
    description: 'Make images from a prompt. Pass saveTo to keep them as files. Without saveTo and without size, aspect, quality, background or seed the link is public and stays; otherwise it opens for 24 hours.',
    inputSchema: z.strictObject({ prompt: z.string(), ...imageOptions }),
    execute: (input: ImageInput) => draw(input),
  },
  blink_ai_image_edit: {
    description: 'Change an image with a prompt, or put several together. Takes links and files on this computer.',
    inputSchema: z.strictObject({ prompt: z.string(), imageUrl: z.string().optional().describe('Link or full path of the image to edit'), images: z.array(z.string()).optional().describe('Several, instead of imageUrl'), ...imageOptions }),
    execute: async (input: ImageInput & { imageUrl?: string; images?: string[] }) => {
      const sources = input.images ?? (input.imageUrl ? [input.imageUrl] : [])
      if (!sources.length) throw new ToolRefusal('NO_IMAGE', 'There is no image to edit.', 'Pass imageUrl, or images for several.')
      return draw(input, sources)
    },
  },
  blink_ai_video: {
    description: 'Make a video from a prompt, from pictures, or by changing or continuing another video. Takes minutes: when it isn’t ready within a minute you get its id for blink_ai_video_status.',
    inputSchema: z.strictObject({
      prompt: z.string(), ...videoOptions,
      firstFrame: z.string().optional().describe('Picture it starts with: link or full path'), lastFrame: z.string().optional().describe('Picture it ends with'),
      references: z.array(z.string()).optional().describe('Pictures, clips or recordings to go by'),
      editVideo: z.string().optional().describe('Video to change: link, full path, or the id of one made here'), extendVideo: z.string().optional().describe('Video to continue, named the same way'),
    }),
    execute: (input: VideoInput & Sources) => film(input, input),
  },
  blink_ai_animate: {
    description: 'Turn a still image into a video. Takes minutes, as blink_ai_video.',
    inputSchema: z.strictObject({ prompt: z.string(), imageUrl: z.string().describe('Link or full path of the image'), ...videoOptions }),
    execute: (input: VideoInput & { imageUrl: string }) => film(input, { firstFrame: input.imageUrl }),
  },
  blink_ai_video_status: {
    description: 'How far a video is; waits up to 45 seconds for it, and saves it with saveTo. Without an id: the videos made in the last days.',
    inputSchema: z.strictObject({ id: z.string().optional(), wait: z.boolean().optional().describe('false: answer at once'), ...saveInput }),
    execute: async (input: { id?: string; wait?: boolean; saveTo?: string; replace?: boolean }) =>
      input.id ? followVideo(input.id, input.wait !== false, await placeFor(input.saveTo, input.replace)) : resourcesRequest('/api/v1/ai/videos?limit=20'),
  },
  blink_ai_speech: {
    description: 'Turn text into speech, or a description into music or a sound effect. Saves the file with saveTo, otherwise answers with a link that opens for 24 hours.',
    inputSchema: speechInput,
    execute: speak,
  },
  blink_ai_transcribe: {
    description: 'Turn a recording or video into text or subtitles, from a link or a file on this computer',
    inputSchema: transcribeInput,
    execute: transcribe,
  },
  blink_ai_call: {
    description: 'Make an AI phone call to any number',
    inputSchema: z.strictObject({
      phoneNumber: z.string().describe('Phone number with country code (e.g. +14155551234)'),
      systemPrompt: z.string().describe('Instructions for the AI voice agent'),
      voice: z.string().optional(),
      firstMessage: z.string().optional().describe('What it says first'),
      from: z.string().optional().describe('Which of the workspace’s numbers calls (blink_phone_list). The oldest one when left out'),
      maxSeconds: z.number().int().optional().describe('Longest call. Default 300'),
    }),
    execute: async (input: { phoneNumber: string; systemPrompt: string; voice?: string; firstMessage?: string; from?: string; maxSeconds?: number }) =>
      resourcesRequest('/api/v1/ai/call', { body: given({ phone_number: input.phoneNumber, system_prompt: input.systemPrompt, voice: input.voice, first_message: input.firstMessage, from_number: input.from, max_duration_seconds: input.maxSeconds }) }),
  },
  blink_ai_call_status: {
    description: 'Check the status of an AI phone call',
    inputSchema: z.strictObject({ callId: z.string() }),
    execute: async ({ callId }: { callId: string }) => resourcesRequest(at`/api/v1/ai/call/${callId}`),
  },
}
