import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { z } from 'zod'
import { appRequest, resourcesFetch, resourcesRequest, ToolRefusal } from '../lib/api.js'
import { confirmed, confirmInput } from '../lib/confirm.js'
import { placeFor, readMedia, save } from '../lib/media.js'
import { fileToSend } from '../lib/project-folder.js'
import { at } from '../shared/api-path.js'
import { peakHours } from '../shared/peak-hours.js'
import { paid } from './ai.js'

// Everything about AI beside the calls in ai.ts: finding a model, numbers and decisions, what calls cost, batches, presets, the balance.

type Reply = Record<string, any>
type Query = Record<string, string | number | boolean | undefined>
export const given = (body: Reply): Reply => Object.fromEntries(Object.entries(body).filter(([, value]) => value !== undefined))
export const withQuery = (path: string, query: Query = {}): string => {
  const params = new URLSearchParams(Object.entries(query).flatMap(([name, value]) => (value === undefined || value === '' ? [] : [[name, String(value)]])))
  return params.size ? `${path}?${params}` : path
}
const core = (path: string, opts?: { method?: string; body?: unknown; headers?: Record<string, string> }) => resourcesRequest('/api/v1/ai' + path, opts) as Promise<Reply>
/** The console's own routes. The key belongs to one workspace, so none is named. */
export const gateway = (path: string, opts?: { method?: string; body?: unknown }) => appRequest('/api/ai-gateway' + path, opts) as Promise<Reply>
/** Everybody's calls instead of those of the person the key belongs to. */
export const everyoneInput = { everyone: z.boolean().optional().describe('true: the whole workspace’s, for an owner or admin whose key has the admin permission') }

// ── Finding a model ──────────────────────────────────────────────────────────

const KINDS = { text: 'language', image: 'image', video: 'video', speech: 'speech', transcription: 'transcription', embedding: 'embedding', rerank: 'reranking', decision: 'evaluation', extraction: 'extraction', realtime: 'realtime' } as const
const kindInput = z.enum(Object.keys(KINDS) as [keyof typeof KINDS, ...(keyof typeof KINDS)[]])

const modelsInput = z.strictObject({
  id: z.string().optional().describe('Everything about one model: options, sizes, voices, every price, its providers with their own prices, peak hours, speed and uptime'),
  type: kindInput.optional(),
  search: z.string().optional().describe('Words in the name or id'),
  maker: z.string().optional().describe('openai, anthropic, google, …'),
  provider: z.string().optional().describe('Who runs it'),
  supports: z.string().optional().describe('Options it must have, separated by commas: tools, structured_outputs, reasoning'),
  input: z.string().optional().describe('Everything it must take: text, image, pdf, audio, video'),
  maxPrice: z.number().optional().describe('Highest first price in dollars, as listed'),
  minContext: z.number().int().optional().describe('Tokens'),
  sort: z.enum(['newest', 'price', '-price', 'context', 'latency', 'throughput', 'name']).optional(),
  allowed: z.boolean().optional().describe('true: only what the plan, this key and the workspace’s AI rules let you call'),
  batch: z.boolean().optional().describe('true: only models blink_ai_batch_create can run, with their batch price'),
  limit: z.number().int().min(1).max(200).optional().describe('Default 30'),
})

const priceText = (p: Reply) => `$${p.usd} per ${p.per === 1 ? '' : `${p.per.toLocaleString('en-US')} `}${p.unit.replace(/_/g, ' ')}${p.when ? ` (${Object.values(p.when).join(', ')})` : ''}`
/** Every usual price, the cache's too. A model that has none, such as one priced by the size, shows its first few. */
function rowPrices(all: Reply[]): Reply[] {
  const usual = all.filter((p) => !p.when && p.usd > 0)
  return usual.length ? usual : all.slice(0, 4)
}

/** One line of the list: enough to choose by. The rest comes with the id. */
const row = (m: Reply) => given({
  id: m.id, name: m.name, type: Object.entries(KINDS).find(([, own]) => own === m.type)?.[0] ?? m.type, context: m.context_window || undefined, plan: m.required_plan,
  prices: rowPrices(m.prices).map(priceText),
  more_prices: m.prices.length - rowPrices(m.prices).length || undefined,
})

/** A model's id is `maker/model`, or one word. */
function modelPath(name: string): string {
  const [maker, id, ...more] = name.split('/')
  if (more.length) throw new ToolRefusal('NO_MODEL_ID', `"${name}" is not a model id.`, 'One looks like openai/gpt-5-mini. Find it with blink_ai_models.')
  return id === undefined ? at`/models/${maker}` : at`/models/${maker}/${id}`
}

async function models(input: z.infer<typeof modelsInput>) {
  if (input.id) {
    const model = await core(modelPath(input.id))
    const { data } = await core(`${modelPath(model.id)}/endpoints`).catch(() => ({ data: undefined })) as Reply
    // The hours in words: in minutes after midnight, with days as numbers, nobody reads them right
    const withPeak = (one: Reply) => { const peak = peakHours(one.pricing); return peak ? { ...one, peak_hours: `${peak.times} times every price, ${peak.when}` } : one }
    return { ...model, ...(data && { endpoints: data.endpoints.map(withPeak) }) }
  }
  const query = { type: input.type && KINDS[input.type], q: input.search, provider: input.provider, supported_parameters: input.supports, input_modalities: input.input, max_price: input.maxPrice, sort: input.sort }
  const { data } = await core(withQuery(input.allowed ? '/models/user' : '/models', query))
  // A model that can be batched is in the list a second time, with this ending and its batch price.
  const offered = input.batch ? (data as Reply[]).filter((m) => m.id.endsWith('-batch')).map((m) => ({ ...m, id: m.id.slice(0, -'-batch'.length), callable: true })) as Reply[] : data as Reply[]
  const found = offered.filter((m) => m.callable && !m.alias_target && (!input.maker || m.owned_by === input.maker.toLowerCase()) && (m.context_window ?? 0) >= (input.minContext ?? 0))
  const limit = input.limit ?? 30
  return { models: found.slice(0, limit).map(row), found: found.length, ...(found.length > limit && { next: 'There are more: add a filter, or raise limit.' }) }
}

// ── Numbers, an order, decisions ─────────────────────────────────────────────

const asset = (path: string) => { const { bytes, type, name } = readMedia(path, ['image', 'pdf']); return [name, { format: type.split('/')[1], data_base64: bytes.toString('base64') }] as const }
const assets = (files: string[] | undefined) => (files?.length ? Object.fromEntries(files.map(asset)) : undefined)

const decideInput = z.strictObject({
  text: z.string().describe('What the questions are about'),
  yesNo: z.array(z.string()).optional().describe('Yes-or-no questions: ["Is this spam?"]'),
  choose: z.array(z.strictObject({ question: z.string(), answers: z.array(z.string()).min(2) })).optional().describe('Questions with a fixed set of answers'),
  files: z.array(z.string()).optional().describe('Full paths of pictures to look at'),
  model: z.string().optional().describe('Model id. blink_ai_models, type "decision"'),
})
async function decide(input: z.infer<typeof decideInput>) {
  const questions = {
    ...Object.fromEntries((input.yesNo ?? []).map((one) => [one, { type: 'noul', instructions: one }])),
    ...Object.fromEntries((input.choose ?? []).map(({ question, answers }) => [question, { type: 'choice', criteria: Object.fromEntries(answers.map((answer) => [answer, ''])) }])),
  }
  if (!Object.keys(questions).length) throw new ToolRefusal('NO_QUESTION', 'There is no question.', 'Pass yesNo or choose.')
  const reply = await core('/decisions', { body: given({ model: input.model ?? 'typesafe-ai/jev', state: input.text, questions, assets: assets(input.files) }) })
  const answers = Object.fromEntries(Object.entries(reply.answers as Record<string, Reply>).map(([question, a]) => [question, a.type === 'noul' ? { answer: a.noul >= 0.5 ? 'yes' : 'no', chance_of_yes: a.noul } : { answer: a.choice, chances: a.probabilities }]))
  return { answers, model: reply.model, ...paid(reply) }
}

const extractInput = z.strictObject({
  text: z.string().describe('The text to read, or what to do with the files'),
  fields: z.record(z.string(), z.strictObject({ type: z.enum(['text', 'number', 'date', 'time', 'datetime', 'duration', 'list']), items: z.enum(['text', 'number', 'date']).optional().describe('For a list'), instructions: z.string().optional(), unit: z.string().optional() })).describe('What to get, by name: { "total": { "type": "number" } }'),
  files: z.array(z.string()).optional().describe('Full paths of pictures or PDFs to read'),
  model: z.string().optional().describe('Model id: a text model, or one of blink_ai_models, type "extraction", which take only fields of text'),
})
async function extract(input: z.infer<typeof extractInput>) {
  const reply = await core('/extractions', { body: given({ model: input.model ?? 'google/gemini-3-flash', state: input.text, fields: input.fields, assets: assets(input.files) }) })
  return { values: Object.fromEntries(Object.entries(reply.answers as Record<string, Reply>).map(([name, a]) => [name, a.value ?? null])), details: reply.answers, model: reply.model, ...paid(reply) }
}

const embedInput = z.strictObject({
  texts: z.array(z.string()).min(1), model: z.string().optional().describe('Model id. blink_ai_models, type "embedding"'), dimensions: z.number().int().optional(),
  saveTo: z.string().optional().describe('Path of a .json file in the project for the vectors. They are long: save them unless you need one here'), replace: z.boolean().optional(),
})
async function embed(input: z.infer<typeof embedInput>) {
  const place = await placeFor(input.saveTo, input.replace)
  const reply = await core('/embeddings', { body: given({ input: input.texts, model: input.model, dimensions: input.dimensions }) })
  const vectors = (reply.data as { embedding: number[] }[]).map((one) => one.embedding)
  return { ...(place ? { file: save(place, JSON.stringify(vectors)) } : { vectors }), count: vectors.length, dimensions: vectors[0]?.length, model: reply.model, ...paid(reply) }
}

// ── What was called, and what it cost ────────────────────────────────────────

const HOUR = 3_600_000
const SPANS: Record<string, number> = { h: HOUR, d: 24 * HOUR, w: 168 * HOUR }
export function moment(value: string | undefined): string | undefined {
  if (!value) return undefined
  const span = /^(\d+)([hdw])$/.exec(value)
  const time = span ? Date.now() - Number(span[1]) * SPANS[span[2]] : Date.parse(value)
  if (!Number.isFinite(time)) throw new ToolRefusal('BAD_TIME', `"${value}" is not a time.`, 'Write 24h, 7d, 2w or a date such as 2026-12-01.')
  return new Date(time).toISOString()
}

const filterInput = {
  since: z.string().optional().describe('24h, 7d, 2w or a date'), until: z.string().optional(),
  model: z.string().optional(), provider: z.string().optional(), type: kindInput.optional(), status: z.enum(['ok', 'failed', 'aborted', 'refused']).optional(),
  keyId: z.string().optional(), projectId: z.string().optional(), app: z.string().optional(), session: z.string().optional(), tags: z.record(z.string(), z.string()).optional().describe('{ "team": "search" }'), ...everyoneInput,
}
interface Filters { since?: string; until?: string; model?: string; provider?: string; type?: keyof typeof KINDS; status?: string; keyId?: string; projectId?: string; app?: string; session?: string; tags?: Record<string, string>; everyone?: boolean }
const tagged = (tags: Filters['tags']) => Object.fromEntries(Object.entries(tags ?? {}).map(([name, value]) => [`tag:${name}`, value]))
const listQuery = (f: Filters): Query => ({ from: moment(f.since), to: moment(f.until), model: f.model, provider: f.provider, type: f.type && KINDS[f.type], status: f.status, key_id: f.keyId, project_id: f.projectId, app: f.app, session: f.session, everyone: f.everyone, ...tagged(f.tags) })

const BY: Record<string, string> = { model: 'model', provider: 'provider', key: 'api_key_id', project: 'project', app: 'app', person: 'user', type: 'api_type', status: 'status', preset: 'preset', session: 'session_id', end_user: 'external_user', error: 'error_code' }
const spendInput = z.strictObject({
  by: z.array(z.string()).max(2).optional().describe(`What to split by: ${Object.keys(BY).join(', ')} or tag:<name>, label:<name>. Default model`),
  per: z.enum(['hour', 'day', 'week', 'month']).optional().describe('A row for each. Days are UTC'),
  metrics: z.array(z.string()).optional().describe('Default total_usage (dollars), request_count, tokens_total, failed_rate. Others: p95_latency, avg_throughput, cache_savings, units, …'),
  ...filterInput, limit: z.number().int().max(1000).optional().describe('Rows. Default 100'),
})
async function spend(input: z.infer<typeof spendInput>) {
  const metrics = input.metrics ?? ['total_usage', 'request_count', 'tokens_total', 'failed_rate']
  const fields = { model: input.model, provider: input.provider, api_type: input.type && KINDS[input.type], status: input.status, api_key_id: input.keyId, project: input.projectId, app: input.app, session_id: input.session, ...tagged(input.tags) }
  const query = given({
    metrics, dimensions: (input.by ?? ['model']).map((one) => BY[one] ?? one), granularity: input.per, limit: input.limit ?? 100, order_by: input.per ? undefined : { field: metrics[0], direction: 'desc' },
    filters: Object.entries(fields).flatMap(([field, value]) => (value ? [{ field, operator: 'eq', value }] : [])), time_range: { start: moment(input.since ?? '30d'), end: moment(input.until) ?? new Date().toISOString() },
  })
  const { answers: [answer] } = await gateway('/analytics', { body: given({ queries: [query], everyone: input.everyone }) })
  if (answer.error) throw new ToolRefusal('BAD_QUESTION', answer.error, 'Change by, metrics or the time, and ask again.')
  // Ids say nothing to a person, so each row has the name beside it.
  const rows = (answer.rows as Reply[]).map((one) => Object.fromEntries(Object.entries(one).map(([name, value]) => [name, answer.labels?.[name]?.[value] ?? value])))
  return { rows, truncated: answer.truncated, of: input.everyone ? 'the whole workspace’s calls' : 'the calls of the person this key belongs to' }
}

// ── Batches ──────────────────────────────────────────────────────────────────

const batchInput = z.strictObject({
  model: z.string().describe('Model id. Not every model can: blink_ai_models with batch: true'),
  prompts: z.array(z.string()).optional().describe('One request for each prompt'),
  system: z.string().optional().describe('System prompt for all of them'),
  maxTokens: z.number().int().optional().describe('Longest answer. A limit also lowers what is held until the batch ends'),
  requests: z.array(z.strictObject({ custom_id: z.string(), body: z.record(z.string(), z.any()) })).optional().describe('Or whole requests in OpenAI’s chat shape, without model'),
  file: z.string().optional().describe('Or the path of a .jsonl file in the project, one { "custom_id", "body" } a line'),
  idempotencyKey: z.string().optional().describe('The same key never starts a second batch: use one when you try again'),
})

async function requestsIn(path: string) {
  const full = await fileToSend(path)
  if (!/\.jsonl$/i.test(full)) throw new ToolRefusal('FILE_KIND', `${basename(full)} is not a .jsonl file.`, 'Give the path of one in the project.')
  return readFileSync(full, 'utf8').split(/\r?\n/).flatMap((line, i) => {
    if (!line.trim()) return []
    let one: Reply | undefined
    try { one = JSON.parse(line) } catch { /* said below */ }
    if (typeof one?.custom_id !== 'string' || typeof one.body !== 'object') throw new ToolRefusal('BAD_LINE', `Line ${i + 1} is not a request.`, 'Each line is { "custom_id": "…", "body": { "messages": […] } }.')
    const { model: _model, ...body } = one.body
    return [{ custom_id: one.custom_id, body }]
  })
}

async function startBatch(input: z.infer<typeof batchInput>) {
  const system = input.system ? [{ role: 'system', content: input.system }] : []
  const requests = input.file ? await requestsIn(input.file) : input.requests
    ?? input.prompts?.map((prompt, i) => ({ custom_id: `prompt-${i + 1}`, body: given({ messages: [...system, { role: 'user', content: prompt }], max_tokens: input.maxTokens }) }))
  if (!requests?.length) throw new ToolRefusal('NO_REQUESTS', 'The batch is empty.', 'Pass prompts, requests or file.')
  const batch = await core('/batches', { headers: { 'Idempotency-Key': input.idempotencyKey ?? randomUUID() }, body: { endpoint: '/v1/chat/completions', model: input.model, requests } })
  return { ...withoutResults(batch), next: `It is answered within 24 hours. Ask with blink_ai_batches, id "${batch.id}", then read blink_ai_batch_results.` }
}
const withoutResults = ({ results: _results, ...batch }: Reply) => batch

const answerIn = (one: Reply) => one.response?.body?.choices?.[0]?.message?.content ?? one.error ?? one.response?.body?.error ?? one.response?.body ?? one
/** Somebody else's come as one file, by a link that opens for five minutes. */
async function theirResults(id: string, saveTo: string | undefined, replace: boolean | undefined) {
  const place = await placeFor(saveTo, replace)
  const { url } = await gateway(withQuery(at`/batches/${id}/results`, { everyone: true }))
  const res = await fetch(url)
  if (!res.ok) throw new ToolRefusal('RESULTS_UNREADABLE', `The answers could not be read (HTTP ${res.status}).`, 'Call this tool again.')
  const text = await res.text()
  const lines = text.split('\n').filter((line) => line.trim())
  if (place) return { file: save(place, text), answers: lines.length }
  const shown = lines.slice(0, 50).map((line) => JSON.parse(line) as Reply)
  return { answers: shown.map((one) => ({ custom_id: one.custom_id, answer: answerIn(one) })), found: lines.length, ...(lines.length > 50 && { next: 'Pass saveTo to get all of them.' }) }
}

async function batchResults({ id, saveTo, replace, cursor, everyone }: { id: string; saveTo?: string; replace?: boolean; cursor?: string; everyone?: boolean }) {
  if (everyone) return theirResults(id, saveTo, replace)
  const page = (from?: string) => core(withQuery(at`/batches/${id}/results`, { cursor: from, limit: saveTo ? 500 : 50 }))
  if (!saveTo) { const { data, next_cursor } = await page(cursor); return { answers: data.map((one: Reply) => ({ custom_id: one.custom_id, answer: answerIn(one) })), next_cursor } }
  const place = await placeFor(saveTo, replace) as string
  const lines: string[] = []
  for (let from: string | undefined, first = true; first || from; first = false) { const { data, next_cursor } = await page(from); lines.push(...data.map((one: Reply) => JSON.stringify(one))); from = next_cursor ?? undefined }
  return { file: save(place, lines.map((line) => `${line}\n`).join('')), answers: lines.length }
}

// ── Presets ──────────────────────────────────────────────────────────────────

const presetInput = z.strictObject({
  name: z.string().describe('1 to 64 lowercase letters, numbers and dashes'),
  model: z.string().optional(), system: z.string().optional().describe('System prompt'),
  config: z.record(z.string(), z.any()).optional().describe('Other options of a chat request: temperature, max_tokens, models (fallbacks), tools, response_format, provider, reasoning'),
  about: z.string().optional().describe('What it is for'),
  replace: z.boolean().optional().describe('true: start afresh. Otherwise what you leave out stays as it is'),
})
async function savePreset(input: z.infer<typeof presetInput>) {
  const { data } = await gateway('/presets') as { data: Reply[] }
  const there = data.some((one) => one.slug === input.name)
  const now = there && !input.replace ? (await gateway(at`/presets/${input.name}`)).data as Reply : undefined
  const before = now?.designated_version
  const reply = await gateway(at`/presets/${input.name}`, { method: 'PUT', body: given({
    name: now?.name, description: input.about, config: given({ ...before?.config, ...input.config, model: input.model ?? input.config?.model ?? before?.config.model }), system_prompt: input.system ?? before?.system_prompt ?? null,
    // Somebody else's save in between is told, never undone.
    from: now?.version,
  }) })
  return { ...reply.data, next: `In use now: name "@preset/${input.name}" as the model of any call.` }
}

export const aiGatewayTools = {
  blink_ai_models: {
    description: 'Find an AI model by kind, maker, abilities, price or context, or read everything about one by its id. Use it before you name a model: names from memory are often gone.',
    inputSchema: modelsInput,
    execute: models,
  },
  blink_ai_embed: { description: 'Turn texts into vectors for search or grouping', inputSchema: embedInput, execute: embed },
  blink_ai_rerank: {
    description: 'Sort documents by how well they answer a question, best first',
    inputSchema: z.strictObject({ query: z.string(), documents: z.array(z.string()).min(1), top: z.number().int().optional().describe('Only the best ones'), model: z.string().optional().describe('Model id. blink_ai_models, type "rerank"') }),
    execute: async (input: { query: string; documents: string[]; top?: number; model?: string }) => {
      const reply = await core('/rerank', { body: given({ query: input.query, documents: input.documents, top_n: input.top, model: input.model }) })
      return { results: reply.results.map((one: Reply) => ({ index: one.index, score: one.relevance_score, document: input.documents[one.index] })), model: reply.model, ...paid(reply) }
    },
  },
  blink_ai_decide: { description: 'Ask yes-or-no and pick-one questions about a text or pictures. Answers with how likely each one is, for a fraction of a text model’s price.', inputSchema: decideInput, execute: decide },
  blink_ai_extract: { description: 'Get named, typed values out of a text, pictures or PDFs', inputSchema: extractInput, execute: extract },
  blink_ai_realtime_secret: {
    description: 'Make a secret for one live voice session, for a browser to open it with: new WebSocket(url, ["realtime", "openai-insecure-api-key." + value]). Never give a browser the API key.',
    inputSchema: z.strictObject({ model: z.string().optional().describe('Model id. blink_ai_models, type "realtime"'), instructions: z.string().optional(), voice: z.string().optional(), expiresInSeconds: z.number().int().min(10).max(300).optional().describe('Default 60') }),
    execute: async (input: { model?: string; instructions?: string; voice?: string; expiresInSeconds?: number }) => core('/realtime/client_secrets', { body: given({
      session: given({ type: 'realtime', model: input.model ?? 'openai/gpt-realtime-mini', instructions: input.instructions, audio: input.voice && { output: { voice: input.voice } } }), expires_after: input.expiresInSeconds && { seconds: input.expiresInSeconds },
    }) }),
  },
  blink_ai_request: {
    description: 'Send any other request to the AI gateway as it is: OpenAI’s Responses, Anthropic’s Messages, provider options. Routes: https://core.blink.new/.well-known/openapi.json',
    inputSchema: z.strictObject({ method: z.enum(['GET', 'POST']), path: z.string().describe('Below /api/v1/ai, such as /responses'), body: z.record(z.string(), z.any()).optional() }),
    execute: async ({ method, path, body }: { method: string; path: string; body?: Reply }) => {
      const route = `/${path.replace(/^\/+/, '').replace(/^api\/v1\/ai\//, '')}`
      if (/^\/?https?:/i.test(path) || route.split(/[/?]/).includes('..')) throw new ToolRefusal('BAD_PATH', 'That is not a path of the AI gateway.', 'Pass one such as /responses.')
      const res = await resourcesFetch('/api/v1/ai' + route, { method, body: body && { ...body, stream: false } })
      const type = res.headers.get('content-type') ?? ''
      if (type.includes('json')) return res.json()
      return /text|xml/.test(type) ? { text: await res.text() } : { type, bytes: (await res.arrayBuffer()).byteLength, next: 'The answer is a file. Use the tool for this kind of model, which can save it.' }
    },
  },
  blink_ai_history: {
    description: 'AI model calls that were made, newest first, or everything about one by its id: tokens, cost, every provider tried. Not phone calls. Shows the calls of the person this key belongs to, unless everyone is true.',
    inputSchema: z.strictObject({ id: z.string().optional().describe('One call, such as gen-1766840400123-…'), content: z.boolean().optional().describe('With id: what was said, if the workspace keeps prompts and this key made the call (or with everyone)'), ...filterInput, limit: z.number().int().max(200).optional().describe('Default 20'), cursor: z.string().optional() }),
    execute: async (input: Filters & { id?: string; content?: boolean; limit?: number; cursor?: string }) => {
      if (!input.id) return gateway(withQuery('/generations', { ...listQuery(input), limit: input.limit ?? 20, cursor: input.cursor }))
      const said = () => (input.everyone ? gateway(withQuery('/content', { id: input.id })) : core(withQuery('/generation/content', { id: input.id })))
      const [{ data }, content] = await Promise.all([gateway(withQuery(at`/generations/${input.id}`, { everyone: input.everyone })), input.content ? said() : undefined])
      return { ...data, ...(content && { content: content.data }) }
    },
  },
  blink_ai_sessions: {
    description: 'Calls grouped by the session they were sent with: how many, which models, what each session cost',
    inputSchema: z.strictObject({ ...filterInput, limit: z.number().int().max(200).optional(), cursor: z.string().optional() }),
    execute: async (input: Filters & { limit?: number; cursor?: string }) => gateway(withQuery('/sessions', { ...listQuery(input), limit: input.limit ?? 20, cursor: input.cursor })),
  },
  blink_ai_spend: { description: 'What AI calls cost, by model, key, project, person, tag or day. The last 30 days unless you say since.', inputSchema: spendInput, execute: spend },
  blink_ai_charts: {
    description: 'Charts saved in the console: list them, save one, rename or share it, delete it',
    inputSchema: z.strictObject({
      action: z.enum(['list', 'save', 'update', 'delete']).optional().describe('Default list'), id: z.string().optional().describe('For update and delete'), name: z.string().optional(), shared: z.boolean().optional().describe('Everyone in the workspace sees it'),
      metric: z.string().optional().describe('Default total_usage'), by: z.string().optional().describe('Default model'), per: z.enum(['hour', 'day', 'week', 'month']).optional(), days: z.number().int().optional().describe('Default 30'), ...everyoneInput, ...confirmInput,
    }),
    execute: async (input: { action?: string; id?: string; name?: string; shared?: boolean; metric?: string; by?: string; per?: string; days?: number; everyone?: boolean; confirm?: boolean }) => {
      if (!input.action || input.action === 'list') return gateway('/charts')
      const metric = input.metric ?? 'total_usage', by = input.by ?? 'model'
      if (input.action === 'save') return gateway('/charts', { body: { name: input.name, shared: !!input.shared, config: { metric, by: BY[by] ?? by, then: null, per: input.per ?? null, shape: 'bars', top: 10, rank: metric, filters: [], range: `${input.days ?? 30}d` } } })
      if (!input.id) throw new ToolRefusal('NO_CHART', 'Which chart?', 'Pass its id from the list.')
      if (input.action === 'update') return gateway(at`/charts/${input.id}`, { method: 'PATCH', body: given({ name: input.name, shared: input.shared, everyone: input.everyone }) })
      confirmed('This deletes the chart, for everyone it is shared with.', input)
      return gateway(withQuery(at`/charts/${input.id}`, { everyone: input.everyone }), { method: 'DELETE' })
    },
  },
  blink_ai_batch_create: { description: 'Send up to 1,000 text requests as one batch: answered within 24 hours, at the model’s lower batch price', inputSchema: batchInput, execute: startBatch },
  blink_ai_batches: {
    description: 'How far a batch is and what it cost, by its id, or all your batches',
    inputSchema: z.strictObject({ id: z.string().optional(), after: z.string().optional().describe('Go on after this id'), limit: z.number().int().max(100).optional(), ...everyoneInput }),
    execute: async ({ id, ...page }: { id?: string; after?: string; limit?: number; everyone?: boolean }) => {
      if (page.everyone) return gateway(withQuery(id ? at`/batches/${id}` : '/batches', page))
      return id ? withoutResults(await core(at`/batches/${id}`)) : core(withQuery('/batches', page))
    },
  },
  blink_ai_batch_results: {
    description: 'The answers of a batch: 50 at a time, or all of them into a .jsonl file with saveTo',
    inputSchema: z.strictObject({ id: z.string(), cursor: z.string().optional(), saveTo: z.string().optional().describe('Path of a .jsonl file in the project'), replace: z.boolean().optional(), ...everyoneInput }),
    execute: batchResults,
  },
  blink_ai_batch_cancel: { description: 'Stop a batch. What was answered until then is kept and charged.', inputSchema: z.strictObject({ id: z.string(), ...everyoneInput }), execute: async ({ id, everyone }: { id: string; everyone?: boolean }) => (everyone ? gateway(at`/batches/${id}/cancel`, { method: 'POST', body: { everyone } }) : withoutResults(await core(at`/batches/${id}/cancel`, { method: 'POST' }))) },
  blink_ai_batch_delete: {
    description: 'Delete a batch that has ended, with its answers',
    inputSchema: z.strictObject({ id: z.string(), ...everyoneInput, ...confirmInput }),
    execute: async (input: { id: string; everyone?: boolean; confirm?: boolean }) => { confirmed(`This deletes batch ${input.id} and its answers. What it cost stays in the numbers.`, input); return gateway(withQuery(at`/batches/${input.id}`, { everyone: input.everyone }), { method: 'DELETE' }) },
  },
  blink_ai_presets: {
    description: 'Presets: a model, its options and a system prompt under one name. All of them, or one with what it holds and its versions.',
    inputSchema: z.strictObject({ name: z.string().optional(), deleted: z.boolean().optional().describe('List the deleted ones') }),
    execute: async ({ name, deleted }: { name?: string; deleted?: boolean }) => {
      if (!name) return gateway(withQuery('/presets', { archived: deleted }))
      const [{ data }, versions] = await Promise.all([gateway(at`/presets/${name}`), gateway(at`/presets/${name}/versions?limit=100`)])
      return { ...data, versions: versions.data.map((one: Reply) => ({ version: one.version, created_at: one.created_at, model: one.config?.model })) }
    },
  },
  blink_ai_preset_save: { description: 'Make a preset or change one. It counts at once for every call that uses it. Older versions are kept.', inputSchema: presetInput, execute: savePreset },
  blink_ai_preset_restore: {
    description: 'Bring a deleted preset back, or go back to an older version',
    inputSchema: z.strictObject({ name: z.string(), version: z.number().int().optional() }),
    execute: async ({ name, version }: { name: string; version?: number }) => gateway(at`/presets/${name}/restore`, { body: given({ version }) }),
  },
  blink_ai_preset_delete: {
    description: 'Delete a preset. Calls that name it fail from then on. It can be restored, unless forever is true.',
    inputSchema: z.strictObject({ name: z.string(), forever: z.boolean().optional().describe('A deleted one: with all its versions'), ...confirmInput }),
    execute: async (input: { name: string; forever?: boolean; confirm?: boolean }) => {
      confirmed(input.forever ? `This deletes the preset ${input.name} and all its versions for good.` : `This deletes the preset ${input.name}: calls that use it fail from now on.`, input)
      return gateway(withQuery(at`/presets/${input.name}`, { forever: input.forever }), { method: 'DELETE' })
    },
  },
  blink_ai_balance: {
    description: 'What is left for AI calls: the AI balance in dollars, plan credits, automatic reload, and this key’s own limit',
    inputSchema: z.strictObject({}),
    execute: async () => {
      const [wallet, key, money] = await Promise.all([core('/credits'), core('/key'), gateway('/balance')])
      return { balance_usd: wallet.data.remaining, plan_credits: wallet.data.plan_credits, reload: money.data.reload, key: key.data }
    },
  },
}
