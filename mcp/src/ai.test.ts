import { afterAll, afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { z } from 'zod'
import { failure } from './lib/answer'
import { allTools } from './tools/index'
import { readable } from './tools/web'

interface Sent { method: string; path: string; body?: any; headers: Headers }
const folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'blink-mcp-ai-')))
const file = (name: string) => path.join(folder, name)
const sent: Sent[] = []
let on: Record<string, (call: Sent) => Response | object> = {}
const realFetch = globalThis.fetch
const realKey = process.env.BLINK_API_KEY, realDir = process.env.BLINK_PROJECT_DIR

beforeEach(() => {
  sent.length = 0
  on = {}
  process.env.BLINK_API_KEY = 'blnk_ak_test'
  process.env.BLINK_PROJECT_DIR = folder
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    const { host, pathname, search } = new URL(url)
    const where = pathname.replace('/api/v1/ai', '').replace('/api/ai-gateway', '/app')
    const form = init.body instanceof FormData ? Object.fromEntries([...init.body.entries()].map(([name, value]) => [name, typeof value === 'string' ? value : `file:${value.name}`])) : undefined
    const call = { method: init.method ?? 'GET', path: (host === 'files' ? `files${pathname}` : where) + search, body: form ?? (init.body && JSON.parse(String(init.body))), headers: new Headers(init.headers) }
    sent.push(call)
    const reply = on[`${call.method} ${call.path.split('?')[0]}`]?.(call) ?? Response.json({ error: { message: `nothing at ${call.path}`, code: 'not_found' } }, { status: 404 })
    return reply instanceof Response ? reply : Response.json(reply)
  }) as typeof fetch
})
afterEach(() => {
  globalThis.fetch = realFetch
  if (realKey === undefined) delete process.env.BLINK_API_KEY
  else process.env.BLINK_API_KEY = realKey
  if (realDir === undefined) delete process.env.BLINK_PROJECT_DIR
  else process.env.BLINK_PROJECT_DIR = realDir
})
afterAll(() => rmSync(folder, { recursive: true, force: true }))

/** As the server runs a tool: the input goes through its schema first. */
async function call(name: keyof typeof allTools, input: Record<string, unknown> = {}): Promise<any> {
  const tool = allTools[name] as unknown as { inputSchema: z.ZodType; execute: (input: any) => Promise<unknown> }
  return tool.execute(tool.inputSchema.parse(input))
}
const PNG = Buffer.from('\x89PNG\r\n\x1a\nrest', 'latin1')
const PNG_URL = `data:image/png;base64,${PNG.toString('base64')}`
writeFileSync(file('photo.png'), PNG)
writeFileSync(file('secret.png'), 'AWS_SECRET=abc')
const PAID = { cost: 0.002, paid_with: 'ai_balance' }

describe('files of the user’s computer', () => {
  it('go to a model only when their bytes are a picture, a recording, a video or a PDF', async () => {
    on['POST /chat/completions'] = () => ({ choices: [{ message: { content: 'A cat' } }], usage: PAID })
    await call('blink_ai_text', { prompt: 'What is it?', files: [file('photo.png')] })
    expect(sent[0].body.messages).toEqual([{ role: 'user', content: [{ type: 'image_url', image_url: { url: PNG_URL } }, { type: 'text', text: 'What is it?' }] }])
    await expect(call('blink_ai_text', { prompt: 'Read it', files: [file('secret.png')] })).rejects.toThrow('is not image')
    await expect(call('blink_ai_text', { prompt: 'Read it', files: ['/nowhere/x.png'] })).rejects.toThrow('There is no file')
    expect(sent).toHaveLength(1)
  })

  it('are never replaced or written where settings live, and that is known before anything is paid', async () => {
    await expect(call('blink_ai_image', { prompt: 'a cat', saveTo: file('photo.png') })).rejects.toThrow('there already')
    await expect(call('blink_ai_image', { prompt: 'a cat', saveTo: file('.zshrc') })).rejects.toThrow('hidden')
    await expect(call('blink_ai_image', { prompt: 'a cat', saveTo: '/tmp/cat.png' })).rejects.toThrow('outside the project')
    await expect(call('blink_ai_speech', { text: 'Hi', saveTo: file('run.sh') })).rejects.toThrow('ending')
    expect(sent).toEqual([])
  })
})

describe('calling models', () => {
  it('answers JSON by a schema, and says what it cost', async () => {
    on['POST /chat/completions'] = () => ({ model: 'a/b', choices: [{ message: { content: '{"age":36}' }, finish_reason: 'stop' }], usage: PAID, generation_id: 'gen-1' })
    expect(await call('blink_ai_text', { prompt: 'Ada is 36', schema: { type: 'object' }, tags: { team: 'search' }, preset: 'reader' })).toEqual({ text: '{"age":36}', json: { age: 36 }, model: 'a/b', finish_reason: 'stop', cost_usd: 0.002, paid_with: 'ai_balance', call_id: 'gen-1' })
    expect(sent[0].body).toMatchObject({ model: '@preset/reader', metadata: { team: 'search' }, response_format: { type: 'json_schema', json_schema: { strict: true } } })
  })

  it('hands back a tool call with the message to go on from', async () => {
    const message = { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'f', arguments: '{}' } }] }
    on['POST /chat/completions'] = () => ({ choices: [{ message }] })
    expect(await call('blink_ai_text', { prompt: 'Hi', tools: [{ type: 'function', function: { name: 'f' } }] })).toMatchObject({ tool_calls: message.tool_calls, message })
    await call('blink_ai_text', { messages: [message, { role: 'tool', tool_call_id: 'c1', content: '4' }] })
    expect(sent[1].body.messages).toHaveLength(2)
    await expect(call('blink_ai_text', {})).rejects.toThrow('nothing to answer')
  })

  it('keeps the public link for a plain image, and saves files of any other', async () => {
    on['POST /image'] = () => ({ result: { data: [{ url: 'https://files/1.png' }] } })
    expect(await call('blink_ai_image', { prompt: 'a cat' })).toEqual({ data: [{ url: 'https://files/1.png' }] })
    on['POST /images/edits'] = () => ({ model: 'g/i', data: [{ b64_json: PNG.toString('base64') }, { b64_json: PNG.toString('base64') }], usage: PAID })
    const made = await call('blink_ai_image_edit', { prompt: 'night', imageUrl: file('photo.png'), n: 2, saveTo: file('new/night.png') })
    expect(made.files).toEqual([file('new/night-1.png'), file('new/night-2.png')])
    expect(readFileSync(made.files[1])).toEqual(PNG)
    await expect(call('blink_ai_image_edit', { prompt: 'day', imageUrl: file('photo.png'), n: 2, saveTo: file('new/night.png') })).rejects.toThrow('there already')
    expect(sent[1].body).toMatchObject({ images: [PNG_URL], response_format: 'b64_json', output_format: 'png' })
  })

  it('follows a video, saves it, and never starts a second one', async () => {
    on['POST /videos'] = () => ({ id: 'vid_1', status: 'pending' })
    on['GET /videos/vid_1'] = () => ({ id: 'vid_1', status: 'completed', model: 'k/v', urls: ['https://files/v.mp4'], usage: PAID })
    on['GET files/v.mp4'] = () => new Response('MP4')
    const made = await call('blink_ai_animate', { prompt: 'zoom', imageUrl: 'https://files/a.png', saveTo: file('v.mp4') })
    expect(made).toMatchObject({ files: [file('v.mp4')], status: 'completed', cost_usd: 0.002 })
    expect(sent.map((one) => `${one.method} ${one.path}`)).toEqual(['POST /videos', 'GET /videos/vid_1', 'GET files/v.mp4'])
    expect(sent[0].headers.get('idempotency-key')).toMatch(/^[0-9a-f-]{36}$/)
    expect(sent[2].headers.get('authorization')).toBeNull()
  })

  it('says how to go on with a video that takes longer, and why one failed', async () => {
    on['GET /videos/vid_1'] = () => ({ id: 'vid_1', status: 'in_progress' })
    expect((await call('blink_ai_video_status', { id: 'vid_1', wait: false })).next).toContain('Never start it again')
    on['GET /videos/vid_1'] = () => ({ id: 'vid_1', status: 'failed', error: 'The prompt was refused' })
    await expect(call('blink_ai_video_status', { id: 'vid_1' })).rejects.toThrow('The prompt was refused')
  })

  it('answers speech with a link or a file, never with the sound itself', async () => {
    on['POST /audio/speech'] = ({ body }) => (body.output_delivery === 'url' ? { url: 'https://files/s.mp3', media_type: 'audio/mpeg', usage: PAID } : new Response('SOUND', { headers: { 'x-cost': '0.01' } }))
    expect((await call('blink_ai_speech', { text: 'Hi' })).url).toBe('https://files/s.mp3')
    expect(await call('blink_ai_speech', { text: 'Hi', saveTo: file('hi.wav') })).toEqual({ file: file('hi.wav'), cost_usd: 0.01 })
    expect(sent[1].body.response_format).toBe('wav')
  })

  it('transcribes a link as before, and a file with what it was asked for', async () => {
    writeFileSync(file('talk.mp3'), 'ID3 sound')
    on['POST /transcribe'] = () => ({ text: 'Hi' })
    on['POST /audio/transcriptions'] = () => new Response('1\nHi\n', { headers: { 'content-type': 'text/plain', 'x-cost': '0.002', 'x-paid-with': 'ai_balance' } })
    await call('blink_ai_transcribe', { url: 'https://files/a.mp3' })
    expect(sent[0].body).toEqual({ audio_url: 'https://files/a.mp3' })
    expect(await call('blink_ai_transcribe', { file: file('talk.mp3'), subtitles: 'srt' })).toEqual({ text: '1\nHi\n', cost_usd: 0.002, paid_with: 'ai_balance' })
    expect(sent[1].body).toEqual({ file: 'file:talk.mp3', response_format: 'srt' })
    await expect(call('blink_ai_transcribe', {})).rejects.toThrow('one of them')
  })
})

describe('finding a model', () => {
  const model = { id: 'a/b', name: 'B', type: 'language', owned_by: 'a', context_window: 1000, required_plan: 'starter', callable: true, prices: [{ unit: 'input_token', per: 1_000_000, usd: 0.25 }] }
  it('lists what can be called, short enough to choose from', async () => {
    on['GET /models'] = () => ({ data: [model, { ...model, id: 'a/off', callable: false }, { ...model, id: '~a/b-latest', alias_target: {} }] })
    expect(await call('blink_ai_models', { type: 'text', supports: 'tools' })).toEqual({ models: [{ id: 'a/b', name: 'B', type: 'text', context: 1000, plan: 'starter', prices: ['$0.25 per 1,000,000 input token'] }], found: 1 })
    expect(sent[0].path).toBe('/models?type=language&supported_parameters=tools')
  })
  it('lists what a batch can run, by the name to use', async () => {
    on['GET /models'] = () => ({ data: [model, { ...model, id: 'a/b-batch', callable: false, prices: [{ unit: 'input_token', per: 1_000_000, usd: 0.1 }] }] })
    expect((await call('blink_ai_models', { batch: true })).models).toMatchObject([{ id: 'a/b', prices: ['$0.1 per 1,000,000 input token'] }])
  })
  it('names every usual price, the cache\'s too, and how many others there are', async () => {
    const price = (unit: string, usd: number, when?: object) => ({ unit, per: 1_000_000, usd, ...(when && { when }) })
    on['GET /models'] = () => ({ data: [{ ...model, prices: [price('input_token', 2), price('input_token', 4, { tier: 'priority' }), price('output_token', 10), price('output_token', 20, { tier: 'priority' }), price('cache_read_token', 0.1), price('cache_write_token', 2.5)] }] })
    expect((await call('blink_ai_models', {})).models[0]).toMatchObject({ prices: ['$2 per 1,000,000 input token', '$10 per 1,000,000 output token', '$0.1 per 1,000,000 cache read token', '$2.5 per 1,000,000 cache write token'], more_prices: 2 })
    on['GET /models'] = () => ({ data: [{ ...model, prices: ['1K', '2K', '4K', '8K', '16K'].map((size) => ({ unit: 'image', per: 1, usd: 1, when: { size } })) }] })
    expect((await call('blink_ai_models', {})).models[0]).toMatchObject({ prices: ['$1 per image (1K)', '$1 per image (2K)', '$1 per image (4K)', '$1 per image (8K)'], more_prices: 1 })
  })
  it('says a provider\'s peak hours in words', async () => {
    on['GET /models/a/b'] = () => model
    on['GET /models/a/b/endpoints'] = () => ({ data: { endpoints: [{ provider_name: 'p', pricing: { peak_pricing: { multiplier: 2, windows: [{ start_minute_utc: 60, end_minute_utc: 240, days_of_week: [1, 2, 3, 4, 5] }] } } }, { provider_name: 'q' }] } })
    const { endpoints } = await call('blink_ai_models', { id: 'a/b' })
    expect(endpoints[0].peak_hours).toBe('2 times every price, Mon-Fri 01:00-04:00 UTC')
    expect(endpoints[1]).toEqual({ provider_name: 'q' })
  })
  it('asks Blink what this key may call', async () => {
    on['GET /models/user'] = () => ({ data: [model] })
    expect((await call('blink_ai_models', { allowed: true })).found).toBe(1)
  })
  it('reads one with its providers', async () => {
    on['GET /models/a/b'] = () => model
    on['GET /models/a/b/endpoints'] = () => ({ data: { endpoints: [{ provider_name: 'p' }] } })
    expect(await call('blink_ai_models', { id: 'a/b' })).toMatchObject({ id: 'a/b', endpoints: [{ provider_name: 'p' }] })
  })
})

describe('numbers, batches and presets', () => {
  it('adds up spending with names instead of ids', async () => {
    on['POST /app/analytics'] = () => ({ answers: [{ rows: [{ api_key_id: 'wak_1', total_usage: 2 }], truncated: false, labels: { api_key_id: { wak_1: 'Server' } } }] })
    expect((await call('blink_ai_spend', { by: ['key'], per: 'day', type: 'image', since: '7d' })).rows).toEqual([{ api_key_id: 'Server', total_usage: 2 }])
    expect(sent[0].body.queries[0]).toMatchObject({ dimensions: ['api_key_id'], granularity: 'day', filters: [{ field: 'api_type', operator: 'eq', value: 'image' }] })
    await expect(call('blink_ai_spend', { since: 'soon' })).rejects.toThrow('not a time')
  })

  it('starts a batch from prompts or a file, and saves every page of answers', async () => {
    on['POST /batches'] = () => ({ id: 'batch_1', status: 'validating', results: null })
    await call('blink_ai_batch_create', { model: 'a/b', prompts: ['One?'], system: 'Brief', idempotencyKey: 'mine' })
    expect(sent[0].body.requests).toEqual([{ custom_id: 'prompt-1', body: { messages: [{ role: 'system', content: 'Brief' }, { role: 'user', content: 'One?' }] } }])
    expect(sent[0].headers.get('idempotency-key')).toBe('mine')
    writeFileSync(file('r.jsonl'), '{"custom_id":"1","body":{"model":"x","messages":[]}}\n')
    await call('blink_ai_batch_create', { model: 'a/b', file: file('r.jsonl') })
    expect(sent[1].body.requests).toEqual([{ custom_id: '1', body: { messages: [] } }])
    await expect(call('blink_ai_batch_create', { model: 'a/b', file: file('secret.png') })).rejects.toThrow('not a .jsonl')
    await expect(call('blink_ai_batch_create', { model: 'a/b', file: '/etc/hosts' })).rejects.toThrow('outside the project')
    on['GET /batches/batch_1/results'] = ({ path: where }) => (where.includes('cursor') ? { data: [{ custom_id: '2' }], next_cursor: null } : { data: [{ custom_id: '1' }], next_cursor: 'n' })
    expect(await call('blink_ai_batch_results', { id: 'batch_1', saveTo: file('out.jsonl') })).toEqual({ file: file('out.jsonl'), answers: 2 })
    expect(readFileSync(file('out.jsonl'), 'utf8')).toBe('{"custom_id":"1"}\n{"custom_id":"2"}\n')
  })

  it('changes only what is named in a preset, on top of the version it read', async () => {
    on['GET /app/presets'] = () => ({ data: [{ slug: 'support' }] })
    on['GET /app/presets/support'] = () => ({ data: { name: 'Support', version: 3, designated_version: { system_prompt: 'Be kind', config: { model: 'a/b', temperature: 1 } } } })
    on['PUT /app/presets/support'] = on['PUT /app/presets/new'] = ({ body }) => ({ data: body })
    await call('blink_ai_preset_save', { name: 'support', config: { temperature: 0 } })
    expect(sent.at(-1)!.body).toEqual({ name: 'Support', config: { model: 'a/b', temperature: 0 }, system_prompt: 'Be kind', from: 3 })
    await call('blink_ai_preset_save', { name: 'new', model: 'c/d' })
    expect(sent.at(-1)!.body).toEqual({ config: { model: 'c/d' }, system_prompt: null })
  })

  it.each([['blink_ai_preset_delete', { name: 'support' }], ['blink_ai_batch_delete', { id: 'batch_1' }], ['blink_ai_charts', { action: 'delete', id: 'aich_1' }], ['blink_phone_release', { numberId: 'wpn_1' }]] as const)('%s sends nothing before a yes', async (name, input) => {
    await expect(call(name, input)).rejects.toThrow('Nothing was changed')
    expect(sent).toEqual([])
  })
})

describe('for the whole workspace', () => {
  it('asks for everybody’s only when told to, and says whose they are', async () => {
    on['GET /app/generations'] = on['GET /app/sessions'] = on['GET /app/batches'] = on['GET /app/content'] = () => ({ data: [] })
    on['GET /app/generations/gen-1'] = () => ({ data: { id: 'gen-1' } })
    on['POST /app/analytics'] = () => ({ answers: [{ rows: [], truncated: false, labels: {} }] })
    on['GET /batches'] = () => ({ data: [] })
    for (const name of ['blink_ai_history', 'blink_ai_sessions', 'blink_ai_batches'] as const) { await call(name); await call(name, { everyone: true }) }
    expect(sent.map((one) => one.path.includes('everyone=true'))).toEqual([false, true, false, true, false, true])
    expect((await call('blink_ai_spend')).of).toContain('person')
    expect((await call('blink_ai_spend', { everyone: true })).of).toContain('whole workspace')
    expect(sent.slice(-2).map((one) => one.body.everyone)).toEqual([undefined, true])
    await call('blink_ai_history', { id: 'gen-1', content: true, everyone: true })
    expect(sent.slice(-2).map((one) => one.path)).toEqual(['/app/generations/gen-1?everyone=true', '/app/content?id=gen-1'])
  })

  it('changes only the rules that are named, and asks before kept prompts go', async () => {
    on['PATCH /app/rules'] = ({ body }) => ({ data: body })
    await call('blink_ai_rules_set', { monthlyBudgetUsd: 200, allowedModels: [] })
    await call('blink_ai_rules_set', { monthlyBudgetUsd: null })
    expect(sent.map((one) => one.body)).toEqual([{ monthly_budget_usd: 200, allowed_models: [] }, { monthly_budget_usd: null }])
    await expect(call('blink_ai_rules_set', { keepPrompts: false })).rejects.toThrow('Nothing was changed')
    await expect(call('blink_ai_rules_set')).rejects.toThrow('is missing')
    expect(sent).toHaveLength(2)
  })

  it('changes labels on top of the version it read', async () => {
    on['GET /app/labels'] = () => ({ data: { version: 4 } })
    on['PATCH /app/labels'] = ({ body }) => ({ data: body })
    await call('blink_ai_labels', { action: 'set', share: 0.1 })
    expect(sent[1].body).toEqual({ share: 0.1, version: 4 })
  })

  it('adds, pauses and tests an export, and says that a signing secret comes once', async () => {
    on['POST /app/exports'] = () => ({ data: { id: 'aex_1' }, signing_secret: 'whsec_1' })
    on['PATCH /app/exports/aex_1'] = () => ({ data: {} })
    on['POST /app/exports/test'] = () => ({ ok: false, error: '401' })
    expect((await call('blink_ai_exports', { action: 'add', tool: 'webhook', settings: { url: 'https://example.com/x' } })).next).toContain('this once')
    await call('blink_ai_exports', { action: 'update', id: 'aex_1', enabled: false })
    writeFileSync(file('langfuse.key'), 'sk-lf-1\n')
    await call('blink_ai_exports', { action: 'update', id: 'aex_1', secretFile: file('langfuse.key') })
    expect(sent.at(-1)?.body).toEqual({ secret: 'sk-lf-1' })
    await expect(call('blink_ai_exports', { action: 'update', id: 'aex_1', secretFile: '/etc/hosts' })).rejects.toThrow('outside the project')
    expect(await call('blink_ai_exports', { action: 'test', id: 'aex_1' })).toEqual({ ok: false, error: '401' })
    expect(sent.map((one) => one.body)).toEqual([{ kind: 'webhook', settings: { url: 'https://example.com/x' } }, { enabled: false }, { secret: 'sk-lf-1' }, { id: 'aex_1' }])
  })

  it('limits an app in dollars', async () => {
    on['PATCH /app/apps/wak_a'] = ({ body }) => body
    expect(await call('blink_ai_apps', { action: 'limit', id: 'wak_a', limitUsd: 20 })).toEqual({ limit_usd: 20 })
    await expect(call('blink_ai_apps', { action: 'limit', id: 'wak_a' })).rejects.toThrow('The limit is missing')
  })

  it('reads somebody else’s batch from its link', async () => {
    on['GET /app/batches/batch_9/results'] = () => ({ url: 'https://files/batch_9' })
    on['GET files/batch_9'] = () => new Response('{"custom_id":"1","error":{"message":"Too long"}}\n')
    expect(await call('blink_ai_batch_results', { id: 'batch_9', everyone: true })).toEqual({ answers: [{ custom_id: '1', answer: { message: 'Too long' } }], found: 1 })
  })

  it.each([['blink_ai_labels', { action: 'delete' }], ['blink_ai_exports', { action: 'delete', id: 'aex_1' }], ['blink_ai_apps', { action: 'end', id: 'wak_a' }]] as const)('%s takes nothing away before a yes', async (name, input) => {
    await expect(call(name, input)).rejects.toThrow('Nothing was changed')
    expect(sent).toEqual([])
  })
})

describe('reading a page', () => {
  it('leaves out markup and scripts', () => {
    expect(readable('<html><script>evil()</script><h1>Shoes</h1><p>Red&nbsp;&amp; blue</p><!-- x --></html>')).toBe('Shoes\nRed & blue')
  })
  it('gets fields out of it by a schema', async () => {
    on['POST /api/v1/fetch'] = () => ({ status: 200, body: '<p>Price: $5</p>' })
    on['POST /chat/completions'] = () => ({ choices: [{ message: { content: '{"price":5}' } }], usage: PAID })
    expect(await call('blink_web_scrape', { url: 'https://shop.test', schema: { type: 'object' } })).toEqual({ url: 'https://shop.test', status: 200, extracted: { price: 5 }, cost_usd: 0.002, paid_with: 'ai_balance' })
    expect(sent[1].body.messages[1].content).toContain('Price: $5')
  })
})

it.each([
  ['blink_ai_request', { method: 'POST', path: '/../../projects/p' }], ['blink_ai_models', { id: 'a/..' }], ['blink_ai_models', { id: 'a/b/c' }], ['blink_ai_video_status', { id: '..' }], ['blink_ai_charts', { action: 'delete', id: '..', confirm: true }],
  ['blink_ai_batch_results', { id: '..' }], ['blink_ai_preset_delete', { name: '..', confirm: true }],
  ['blink_ai_history', { id: '..', everyone: true }], ['blink_ai_batches', { id: '..', everyone: true }], ['blink_ai_batch_cancel', { id: '..', everyone: true }], ['blink_ai_batch_results', { id: '..', everyone: true }],
  ['blink_ai_exports', { action: 'delete', id: '..', confirm: true }], ['blink_ai_exports', { action: 'update', id: '../rules', enabled: false }], ['blink_ai_apps', { action: 'end', id: '..', confirm: true }], ['blink_ai_apps', { action: 'limit', id: '..', limitUsd: 5 }],
] as const)('%s %j sends nothing: it leads elsewhere', async (name, input) => {
  await expect(call(name, input)).rejects.toThrow()
  expect(sent).toEqual([])
})

it('a refusal of the gateway keeps its code', async () => {
  on['POST /embeddings'] = () => Response.json({ error: { message: 'Your balance is used up.', type: 'x', code: 'insufficient_quota' } }, { status: 402 })
  const error = await call('blink_ai_embed', { texts: ['a'] }).catch((err) => err)
  expect(failure(error)).toMatchObject({ isError: true, structuredContent: { error: { message: 'Your balance is used up.', status: 402, code: 'insufficient_quota' } } })
  expect(existsSync(file('vectors.json'))).toBe(false)
})
