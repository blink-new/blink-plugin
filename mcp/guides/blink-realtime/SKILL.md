---
name: blink-realtime
description: WebSocket pub/sub messaging with channels, presence tracking, and message history. Real-time communication for chat, collaboration, and live updates.
metadata:
  short: "Live updates, chat, presence"
  commands: "realtime"
---

**Requires auth**: initialize with `auth: { mode: 'managed' }` for realtime to work.

## Getting Started

```bash
# From a terminal, your blink login is enough

# blink realtime publish <channel> <data>
blink realtime publish chat-room '{"text":"Hello everyone!"}'

# --type is what the app reads as message.type (default: message)
blink realtime publish notifications '{"level":"info","text":"Deploy complete"}' --type alert

# Who is in a channel now, and the messages it still holds (oldest first, up to 1000)
blink realtime presence chat-room --json
blink realtime messages chat-room --limit 100 --json   # next page: --after <id of the last one>
```

## MCP Tools

| Tool | Description |
|------|-------------|
| `blink_realtime_publish` | Publish an event to a channel. It gets the key by itself |

## SDK Methods

```typescript
// Simple subscribe/publish
const unsubscribe = await blink.realtime.subscribe('chat-room', (message) => {
  console.log(message.data)
})

await blink.realtime.publish('chat-room', 'message', { text: 'Hello!' })
unsubscribe()
```

## Channel API (Advanced)

```typescript
const channel = blink.realtime.channel('game-lobby')

await channel.subscribe({
  userId: user.id,
  metadata: { displayName: user.name, status: 'online' }
})

channel.onMessage((msg) => {
  if (msg.type === 'chat') addMessage(msg.data)
})

channel.onPresence((users) => {
  setOnlineUsers(users)
})

await channel.publish('chat', { text: 'Hello!' }, { userId: user.id })

const history = await channel.getMessages({ limit: 50 })
const users = await channel.getPresence()

await channel.unsubscribe()
```

## Message Format

```typescript
{
  id: '1640995200000-0',
  type: 'chat',
  data: { text: 'Hello!' },
  timestamp: 1640995200000,
  userId: 'user123',
  metadata: { displayName: 'John' }
}
```

## Presence Format

```typescript
{
  userId: 'user123',
  metadata: { displayName: 'John', status: 'online' },
  joinedAt: 1640995200000,
  lastSeen: 1640995230000
}
```

## React Cleanup (Critical)

```typescript
useEffect(() => {
  if (!user?.id) return

  let channel: any = null

  const init = async () => {
    channel = blink.realtime.channel('room')
    await channel.subscribe({ userId: user.id })
    channel.onMessage((msg: any) => setMessages(prev => [...prev, msg]))
  }

  init().catch(console.error)

  return () => { channel?.unsubscribe() }
}, [user?.id])
```

**Never** return cleanup from inside an async function — it gets lost. Store channel reference outside and clean up synchronously.

## Use Cases

- **Chat apps** — messages + presence + history
- **Live collaboration** — cursor positions, document edits
- **Notifications** — real-time alerts pushed to connected clients
- **Gaming** — game state sync, lobby management
- **Dashboards** — live data updates
