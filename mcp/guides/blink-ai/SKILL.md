---
name: blink-ai
description: AI gateway for any code. One address (https://core.blink.new/api/v1/ai) and one key for text, image, video, speech, transcription and embedding models, with the OpenAI, Anthropic and AI SDKs. Fallback models, presets, prices per call. Also AI phone calls, the blink CLI and MCP tools, and blink.ai inside Blink apps.
metadata:
  short: "AI models, images, speech, web search"
  commands: "ai search fetch scrape"
---

## Pick the way in

| Your code | Use | Key |
|---|---|---|
| A server, a script, or an app hosted anywhere | The gateway, with the SDK you know | `BLINK_API_KEY` (`blnk_ak_...`) |
| A Blink backend (`backend/index.ts`) | The gateway | `env.BLINK_BACKEND_AI_KEY`, already there |
| A Blink app's web or mobile code | `blink.ai` of `@blinkdotnew/sdk` | the publishable key and a signed-in user |
| One job in a terminal or a chat | `blink ai ...` or the MCP tools | your login |

**Never put a `blnk_ak_` key in browser or mobile code.** The gateway needs the Starter plan or higher. The workspace's owner makes keys at https://developers.blink.new/api-keys?new=1.

## The gateway

```text
https://core.blink.new/api/v1/ai
```

Change the address and the key; the rest of the code stays. Any text model works in both SDKs.

```js
import OpenAI from 'openai'

const ai = new OpenAI({ apiKey: process.env.BLINK_API_KEY, baseURL: 'https://core.blink.new/api/v1/ai' })

const answer = await ai.chat.completions.create({
  model: 'anthropic/claude-sonnet-5.6',
  messages: [{ role: 'user', content: 'Explain DNS to a child.' }],
})
console.log(answer.choices[0].message.content, answer.usage.credits)
```

```js
import Anthropic from '@anthropic-ai/sdk'

// No /v1 at the end: this SDK adds it.
const claude = new Anthropic({ apiKey: process.env.BLINK_API_KEY, baseURL: 'https://core.blink.new/api/v1/ai' })

const message = await claude.messages.create({
  model: 'openai/gpt-6-luna',
  max_tokens: 1024,
  messages: [{ role: 'user', content: 'Explain DNS to a child.' }],
})
console.log(message.content[0].text)
```

The AI SDK takes the same address through `createOpenAICompatible` from `@ai-sdk/openai-compatible`.

### Find a model

Don't guess a name or copy one from memory. The list is public, and each entry has its price, abilities and `required_plan`:

```bash
curl "https://core.blink.new/api/v1/ai/models?type=image&sort=newest"
```

`type` is `language`, `image`, `video`, `speech`, `transcription`, `embedding`, `reranking` or `realtime`. `~anthropic/claude-sonnet-latest` is always the newest of a line, and `blink/auto` picks a model for each request.

### Images

```js
const image = await ai.images.generate({
  model: 'openai/gpt-image-2.6-flare',
  prompt: 'A lighthouse at dawn, soft watercolor',
  size: '1024x1024',
  response_format: 'url', // opens for 24 hours, so save the file
})
console.log(image.data[0].url)
```

`POST /images/edits` changes pictures: upload `image`, or send up to 16 links in `images`.

### Video

A video is a job. Start it, then ask until it is done:

```js
const base = 'https://core.blink.new/api/v1/ai'
const headers = { Authorization: `Bearer ${process.env.BLINK_API_KEY}`, 'Content-Type': 'application/json' }

let video = await fetch(`${base}/videos`, {
  method: 'POST',
  headers: { ...headers, 'Idempotency-Key': crypto.randomUUID() },
  body: JSON.stringify({ model: 'google/veo-3.1-lite-generate-001', prompt: 'Waves at sunrise', duration: 4 }),
}).then((res) => res.json())

while (video.status === 'pending' || video.status === 'in_progress') {
  await new Promise((done) => setTimeout(done, 5000))
  video = await fetch(`${base}/videos/${video.id}`, { headers }).then((res) => res.json())
}
console.log(video.urls ?? video.error)
```

Send the same `Idempotency-Key` when you retry, or you may pay for two. `image_url` starts from a picture, and `callback_url` calls you instead of polling.

### Speech and transcription

```js
import { createReadStream } from 'node:fs'
import { writeFile } from 'node:fs/promises'

const speech = await ai.audio.speech.create({ model: 'openai/tts-1', voice: 'nova', input: 'Your order is on its way.' })
await writeFile('speech.mp3', Buffer.from(await speech.arrayBuffer()))

const heard = await ai.audio.transcriptions.create({ model: 'openai/gpt-transcribe', file: createReadStream('speech.mp3') })
console.log(heard.text)
```

`/audio/speech` also makes music (`elevenlabs/music-v2.5`) and sound effects (`elevenlabs/sound-effects-v2`).

### Fallbacks and presets

`models` lists what to try when the first model fails, for text, reranking and decisions. A preset keeps a model, its fallbacks, options and a system prompt under one name, so they change without a deploy. Save one by sending the request to its own address, then use its name as the model:

```bash
curl https://core.blink.new/api/v1/ai/presets/support-reply/chat/completions \
  -H "Authorization: Bearer $BLINK_API_KEY" -H "Content-Type: application/json" \
  -d '{"model":"anthropic/claude-haiku-5.5","models":["openai/gpt-6-luna"],"messages":[{"role":"system","content":"You answer customers of a bike shop. Be brief."}]}'
```

```js
await ai.chat.completions.create({ model: '@preset/support-reply', messages })
```

### Price and errors

- Each answer has `usage.credits`. Speech has it in the header `x-credits-charged`, and a video in its finished job. A call costs at least 0.1 credits, and one that fails before it answers is free.
- Branch on `error.code`. Retry 429 (after `Retry-After`) and 502 to 504. Don't retry 400 to 404.
- 402 `insufficient_quota`: out of credits. 403 `free_tier_blocked` or `model_tier_restricted`: the plan. Tell the user; don't work around it.

More: https://blink.new/docs/reference/api-gateway (embeddings, reranking, live voice, provider rules, web search, activity).

## CLI

```bash
blink ai text "Summarize quantum computing" --system "Be brief"
blink ai image "A sunset over mountains" --output ./sunset.jpg
blink ai image-edit "make it night" https://example.com/photo.jpg
blink ai video "A cooking scene" --aspect 9:16
blink ai animate "slow zoom out" ./photo.jpg
blink ai speech "Hello world" --voice nova --output hello.mp3
blink ai transcribe ./recording.mp3
blink ai call "+14155551234" "Confirm the appointment at 3pm" --voice openai:nova
```

`--model` picks another model and `--json` prints the whole answer. A call needs a phone number in the workspace: see `blink skills get notifications`.

## The web, from a terminal

```bash
blink search "latest AI news" --count 10
blink scrape https://example.com --text                 # readable text, no HTML
blink scrape https://example.com --extract "all prices"  # what you ask for, read by AI
blink fetch https://api.github.com/users/octocat
```

MCP: `blink_web_search` · `blink_web_fetch`

## MCP Tools

`blink_ai_text` · `blink_ai_image` · `blink_ai_image_edit` · `blink_ai_video` · `blink_ai_animate` · `blink_ai_speech` · `blink_ai_transcribe` · `blink_ai_call` · `blink_ai_call_status`

## `blink.ai` in a Blink app

```typescript
const { text } = await blink.ai.generateText({ prompt: 'Hello' })
await blink.ai.streamText({ prompt: 'Write a story' }, (chunk) => setText((prev) => prev + chunk))
const { data } = await blink.ai.generateImage({ prompt: 'A robot' })               // data[0].url
const { result } = await blink.ai.generateVideo({ prompt: 'Ocean waves' })         // result.video.url
const { url } = await blink.ai.generateSpeech({ text: 'Hello', voice: 'nova' })
const { text: heard } = await blink.ai.transcribeAudio({ audio: audioData, language: 'en' })
```

- An image you pass in must be a public `https://` link that ends in `.jpg`, `.png`, `.gif` or `.webp`: upload it with `blink.storage` first.
- A `generateObject` schema must be `type: "object"`, so wrap an array in one.
- `blink.ai` transcribes with `fal-ai/whisper` (default) or `fal-ai/wizper` only.
- Write a system prompt for the job at hand, never "You are a helpful assistant".
