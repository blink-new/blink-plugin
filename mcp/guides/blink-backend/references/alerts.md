# Hear about errors

Blink sends no alerts by itself. There are two ways to get them, and an app that matters uses both:

- **With cron, from any computer:** sees everything in the log, and notices when the backend is down.
- **From the backend itself:** tells you about a crash at once and about failed jobs within minutes. No computer has to be on.

Send where to look, not the lines. They hold what the app's users sent.

## With cron

Every 5 minutes it asks whether a console line, a job or a deploy failed in the last 6. A line can reach the log a few seconds late, so the times overlap: an error at the edge is told twice, never missed. `requests` are left out, because those count every 404 a bot causes. A crash in a route is a console line anyway.

Save as `/home/me/blink-alert.sh` and make it executable (`chmod +x`):

```bash
#!/bin/sh
# cron starts with almost no PATH: name the folders of node and blink (command -v node blink)
PATH=/usr/local/bin:/usr/bin:/bin
blink logs <project_id> --errors --source console,jobs,site --since 6m --exit-code > /dev/null 2>&1 && exit 0
curl -fsS -o /dev/null -H 'Content-Type: application/json' -d '{"text":"Something failed in <project_id>. See it: blink logs <project_id> --errors --since 15m"}' "$ALERT_WEBHOOK"
```

The line for `crontab -e`:

```text
*/5 * * * * ALERT_WEBHOOK=https://hooks.slack.com/services/... /home/me/blink-alert.sh
```

It uses the `blink login` of the user whose crontab it is, or `BLINK_API_KEY`. The message also comes when the log could not be read: a check that can't look should not stay silent. Try it once with `env -i HOME="$HOME" ALERT_WEBHOOK=... /home/me/blink-alert.sh`, which is about what cron gives it.

## From the backend

A Blink key can't be stored in the project's variables, so a backend can't read the log. It doesn't have to: it sees its crashes itself, and its own credential lists the jobs that failed.

```bash
blink env set ALERT_WEBHOOK https://hooks.slack.com/services/...
```

In `backend/index.ts`:

```typescript
import { createClient } from '@blinkdotnew/sdk'
import { HTTPException } from 'hono/http-exception'

async function tell(env: Record<string, string>, text: string) {
  const res = await fetch(env.ALERT_WEBHOOK, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: `${text} in ${env.BLINK_PROJECT_ID}. See it: blink logs --errors --since 15m` }),
  })
  if (!res.ok) console.error(`The alert was not taken: ${res.status}`)
}

let told = 0 // each running copy tells at most once in 5 minutes; a busy backend has several copies
app.onError((error, c) => {
  if (error instanceof HTTPException) return error.getResponse() // an answer you chose, no crash
  console.error(error) // keeps it in the log
  if (Date.now() - told > 5 * 60_000) {
    told = Date.now()
    c.executionCtx.waitUntil(tell(c.env, 'A route crashed'))
  }
  return c.json({ error: 'Something went wrong' }, 500)
})
```

And a case in the `POST /api/queue` handler (`blink skills get queue` has the whole handler, with the signature check), for jobs that failed for good:

```typescript
case 'error-alert': {
  const blink = createClient({ projectId: c.env.BLINK_PROJECT_ID, secretKey: c.env.BLINK_SECRET_KEY })
  const since = Date.now() - 6 * 60_000
  const failed = (await blink.queue.listDead()).filter((job) => Date.parse(`${job.failed_at.replace(' ', 'T')}Z`) > since)
  if (failed.length) await tell(c.env, `${failed.length} jobs failed`)
  return c.json({ ok: true })
}
```

```bash
blink backend deploy
blink queue schedule create error-alert "*/5 * * * *"
blink queue schedule run error-alert                     # once now, to try it (a new version takes some seconds to be everywhere)
blink queue schedule pause error-alert                   # while you repair something
```

A backend that is down can't tell you so, and a failed site deploy isn't seen here either. That is what cron is for.
