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

**Never put a `blnk_ak_` key in browser or mobile code.** The gateway needs the Starter plan or higher. The workspace's owner makes keys at https://cloud.blink.new/api-keys?new=1.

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
blink ai models --type text --supports tools --sort price   # or: curl "https://core.blink.new/api/v1/ai/models?type=language&sort=price"
blink ai models --type image --allowed                      # only what your plan, key and workspace rules let you call
blink ai models google/gemini-3-pro-image                   # everything about one: options, sizes, every price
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

- Each answer has `usage.credits`. Speech has it in the header `x-credits-charged`, and a video in its finished job. Text calls (chat, embeddings, reranking, decisions, extractions) take exactly their price, with no minimum. Images, video, speech, music, transcripts and live voice take at least 0.1 credits when plan credits pay, as does every call of `blink.ai` in an app. A call that fails before it answers is free.
- Branch on `error.code`. Retry 429 (after `Retry-After`) and 502 to 504. Don't retry 400 to 404.
- 402 `insufficient_quota`: out of credits. 403 `free_tier_blocked` or `model_tier_restricted`: the plan. Tell the user; don't work around it.

More: https://cloud.blink.new/docs/ai-gateway (embeddings, reranking, live voice, provider rules, web search, activity).

## CLI

```bash
blink ai text "Summarize quantum computing" --system "Be brief"
blink ai text "What is on this receipt?" --file receipt.jpg --schema schema.json   # an answer in JSON by your schema
blink ai text "Plan a trip" --chat trip.json                                       # run it again to go on talking
blink ai image "A sunset over mountains" --model google/gemini-3-pro-image --aspect 16:9 --output ./sunset.png
blink ai image-edit "make it night" ./photo.jpg --output ./night.png
blink ai video "A cooking scene" --model google/veo-3.1-lite-generate-001 --aspect 9:16 --output cooking.mp4
blink ai animate "slow zoom out" ./photo.jpg
blink ai speech "Hello world" --voice nova --output hello.mp3
blink ai transcribe ./recording.mp3 --model openai/whisper-1 --format srt --output recording.srt
blink ai embed --file products.txt --output vectors.json
blink ai rerank "how do I get a refund" --file articles.txt --top 3
blink ai decide @ticket.txt --choose "Which team?=billing,technical" --ask "Is the customer angry?"
blink ai extract "Read the invoice" --file invoice.pdf --field total:number --field due:date
blink ai call "+14155551234" "Confirm the appointment at 3pm" --voice openai:nova
```

- The answer goes to stdout, its cost and id to stderr. `--json` prints the whole answer, cost included.
- A video takes minutes. `--no-wait` prints its id; `blink ai videos <id> --wait --output clip.mp4` comes back for it. Never start it again because a command was stopped: it goes on and is charged.
- **Save files with `--output`.** Links of a model you name open for 24 hours, so never put one into an app.
- `--tools tools.json` lets a model call your functions: it prints what it wants to call, you answer with `--chat c.json --tool-result <id>=<value>`.
- `blink ai realtime "Hi" --output answer.wav` talks to a live voice model, and `blink ai realtime --secret` makes the secret a browser opens a session with.
- What has no command: `blink ai request POST /responses --data @body.json`.
- A phone call needs a phone number in the workspace: see `blink skills get notifications`.

### What was called, and what it cost

```bash
blink ai spend --by model,day --since 7d          # or key, project, app, person, tag:<name>
blink ai calls --status failed --since 24h
blink ai calls <id> --content                     # one call; its words only if the workspace keeps prompts
blink ai sessions
blink ai balance                                  # dollars and credits left, and this key's own limit
blink ai balance add 25                           # shows the price with its fee; with --yes it charges the card on file
blink ai balance reload                           # whether it fills up by itself; `on` or `off` changes that
```

Adding money and automatic reload spend the user's money: say the price, and add `--yes` only after they agreed to it. Never choose the amount for them. The first time, or without the permission, the command prints one link for a person (exit code 9).

A key reads the calls of the person it belongs to. `--everyone` on these commands, on `batch` and on `charts` reads the whole workspace's: for an owner or admin whose key has the `admin` permission. Tag calls (`--tag team=search`, or `metadata` in a request) to split the numbers your own way.

### Batches and presets

```bash
blink ai batch create questions.txt --model openai/gpt-6-luna --system "One word" --output answers.jsonl
blink ai batch create requests.jsonl              # prints an id; then: blink ai batch get <id> --wait
blink ai batch results <id> --output answers.jsonl
blink ai presets save support-reply --model anthropic/claude-haiku-4.5 --system @support.md
blink ai text "Where is my order?" --preset support-reply
```

A batch takes up to 1,000 requests, answers within 24 hours and costs less. Not every model can run one: `blink ai models --batch`. Saving a preset changes it for every call that uses it, at once; `blink ai presets restore support-reply --to 3` goes back.

### For the whole workspace: rules, labels, exports, apps

```bash
blink ai rules                                    # what every call is held to: models, providers, budget
blink ai rules set --budget 200 --alerts 50,80,100
blink ai rules set --allow-models "openai/*,anthropic/*" --zdr on
blink ai labels set --question "Department=Sales,Support,Other" --share 10%   # then: blink ai spend --by label:Department
blink ai exports add langfuse --set public_key=pk-lf-123 --secret @langfuse.key
blink ai exports test <id>
blink ai apps                                     # apps that run AI at your cost: limit <id> <usd>, end <id>
```

Anyone in the workspace reads the rules and labels. Changing them, and everything about exports, takes an owner or admin and a key with the `admin` permission. Without it the command prints a link and exits with 9: show the user the link, then run the same command again. `--budget none` and `--allow-models any` lift a rule. Letting a new app in is always a person's step.

**Four limits, and each stops something else.** Ask the user which cost they mean before you set one:

| Limit | What it stops |
|---|---|
| `blink ai rules set --budget 200` | AI calls with any key of the workspace, all together, in a month |
| `blink api-keys create "CI" --limit 20` | AI calls with this one key |
| `blink security set --daily-ai-credits 20` | AI in the app for one of its users, in a day |
| `blink credits reload on --max-monthly 100` | Only the automatic charges to the card: calls go on while there are credits |

None of them stops phone calls, email or web data.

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
