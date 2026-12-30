---
name: blink-auth
description: Authentication with managed and headless modes. Social providers, email/password, email verification and sign-up settings, magic links, RBAC, and the security policy that decides which modules (db, ai, storage, realtime, rag) need a signed-in user.
metadata:
  short: "Sign-in, users, roles, who may read what"
  commands: "auth-config security cors"
---

**Important**: Enable providers via CLI or MCP before using them in your app: `blink auth-config set --provider google --enabled true`

## MCP Tools

`blink_auth_get_config` · `blink_auth_set_config`

## Getting Started

```bash
# Enable auth providers via CLI
blink auth-config set --provider google --enabled true
blink auth-config set --provider github --enabled true
blink auth-config set --provider email --enabled true
```

## Email verification and open sign-up

`blink auth-config set` changes providers and mode only. Email settings live in the same config: read it, edit it, write the whole object back.

The curl recipes below need `BLINK_API_KEY` set to your workspace key (`blnk_ak_...`); `blink login` alone keeps it in the CLI's config, not the environment.

```bash
APP=${BLINK_APP_URL:-https://blink.new}; P=<project_id>; H="Authorization: Bearer $BLINK_API_KEY"  # workspace key, blnk_ak_...
curl -s "$APP/api/projects/$P/auth" -H "$H"
# → {"auth":{"providers":{"email":true,"google":true,...},"email":{"require_verification":true,"allow_signup":true}}}
# PUT back the inner object (the value of "auth", not {"auth":...}) with your edits, e.g. "require_verification": false.
# A wrapped {"auth":...} body still returns success but loses the mode and email settings.
curl -s -X PUT "$APP/api/projects/$P/auth" -H "$H" -H 'Content-Type: application/json' -d '<the edited auth object>'
```

The GET shows what sign-in does now, also in a project that never saved these settings. A provider is `true`, `false`, or your own credentials with `disabled: true` while they are off.

## Which modules need a signed-in user (security policy)

Each module (`db`, `ai`, `storage`, `realtime`, `rag`, `agent`, `queue`, …) has `require_auth`; a module with no rule of its own follows `defaults.require_auth`, except `db` (a missing db rule is enforced as sign-in required, whatever `get` shows) and `analytics` (public). Read it with `blink security get --json`.

Change one module with one call; every other module and table rule keeps its stored value:

```bash
blink security set --module ai --require-auth true
```

Who may read and change the rows of a table is a rule of its own: `blink skills get database`.

**Web addresses:** `blink cors set --origins https://example.com https://admin.example.com` names the addresses whose requests Blink accepts without a key. It replaces the list, so name them all, and it can take five minutes.

**That list is no lock.** A request that carries the project's publishable key or a signed-in person's token is accepted from any address, and your app sends one of the two. What protects data is who may read and change it: the rules above. When the user wants "only my site may call this", set the list and tell them so.

MCP: `blink_security_get`, `blink_security_set`, `blink_cors_get`, `blink_cors_set`.

Making ai, agent, rag, queue, sandbox or data public bills every anonymous call to the user's credits, so the command refuses it (`NEEDS_APPROVAL`). The owner allows it in the console: `blink open settings`. Don't look for another way.

## Two Auth Modes

### Managed Mode (Quick Setup)

Redirects to hosted auth page. Best for websites and MVPs. **Not for mobile.**

> **CRITICAL**: In managed mode, ONLY `blink.auth.login()` and `blink.auth.logout()` are available. Calling `signInWithGoogle()`, `signInWithEmail()`, or any other auth method will throw: `"signInWithGoogle is only available in headless mode"`. If you need a custom auth UI, use headless mode instead.

```typescript
const blink = createClient({
  projectId: import.meta.env.VITE_BLINK_PROJECT_ID || 'your-project-id',
  publishableKey: import.meta.env.VITE_BLINK_PUBLISHABLE_KEY || 'blnk_pk_xxx',
  auth: { mode: 'managed' },
})

blink.auth.login()                            // ✅ Redirects to blink.new/auth
blink.auth.login('https://app.com/dashboard') // ✅ Custom redirect after login
blink.auth.logout()                           // ✅ Sign out

// ❌ These ALL throw in managed mode:
// blink.auth.signInWithGoogle()
// blink.auth.signInWithEmail(email, password)
// blink.auth.signUp({ email, password })
```

### Headless Mode (Custom UI)

Full control over the auth UI. **Required for mobile (Expo/React Native) and any custom sign-in form.**

```typescript
const blink = createClient({
  projectId: import.meta.env.VITE_BLINK_PROJECT_ID || 'your-project-id',
  publishableKey: import.meta.env.VITE_BLINK_PUBLISHABLE_KEY || 'blnk_pk_xxx',
  auth: { mode: 'headless' },  // ← must be headless for all methods below
})

await blink.auth.signUp({ email, password })
await blink.auth.signInWithEmail(email, password)
await blink.auth.signInWithGoogle()    // ✅ only works in headless mode
await blink.auth.signInWithGitHub()
await blink.auth.signInWithApple()
await blink.auth.signInWithMicrosoft()
```

### Mode Comparison


| Feature  | Managed       | Headless     |
| -------- | ------------- | ------------ |
| Setup    | 1 line        | Custom UI    |
| Mobile   | ❌             | ✅ Required   |
| Branding | Blink-branded | Fully custom |


## Auth State Listener (Required for React)

```typescript
useEffect(() => {
  const unsubscribe = blink.auth.onAuthStateChanged((state) => {
    setUser(state.user)
    if (!state.isLoading) setLoading(false)  // Only set false, never reset to true
  })
  return unsubscribe
}, [])
```

**Loading state**: Always show a spinner or skeleton while loading — never `return null` (causes blank screen in production).

## Signup with Custom Fields

```typescript
await blink.auth.signUp({
  email: 'user@example.com',
  password: 'password123',
  displayName: 'John Doe',
  role: 'editor',
  metadata: { company: 'Acme Inc' },
})
```

## Testing with made-up people

Use addresses that end in `.test`, like `ana@todo.test`: `signUp` in headless mode signs them in at once, and no mailbox is needed. `example.com` is refused. Give each person their own `createClient`, so their sessions stay apart, and check that one can't read the other's rows. https://blink.new/docs/cloud/auth/testing.md

## Password Reset

```typescript
await blink.auth.sendPasswordResetEmail(email)
await blink.auth.confirmPasswordReset(token, newPassword)

// Custom email: SERVER-ONLY (backend), never browser code.
// Returns a live reset token, so it needs the secret key; without it the call fails (403).
const serverBlink = createClient({ projectId: env.BLINK_PROJECT_ID, secretKey: env.BLINK_SECRET_KEY })
const { token, resetUrl } = await serverBlink.auth.generatePasswordResetToken(email)
```

`generateMagicLinkToken()` has the same rule. From browser code, use `sendPasswordResetEmail()` / `sendMagicLink()`.

## Magic Links

```typescript
await blink.auth.sendMagicLink(email)
await blink.auth.verifyMagicLink(token)
```

## RBAC (Role-Based Access)

```typescript
const blink = createClient({
  projectId: import.meta.env.VITE_BLINK_PROJECT_ID || 'your-project-id',
  publishableKey: import.meta.env.VITE_BLINK_PUBLISHABLE_KEY || 'blnk_pk_xxx',
  auth: {
    mode: 'headless',
    roles: {
      admin: { permissions: ['*'] },
      editor: { permissions: ['posts.create', 'posts.update'], inherit: ['viewer'] },
      viewer: { permissions: ['posts.read'] },
    },
  },
})

blink.auth.can('posts.update')    // Check permission
blink.auth.hasRole('admin')       // Check role
```

## Core Methods

```typescript
const user = await blink.auth.me()
await blink.auth.updateMe({ displayName: 'New Name' })
const token = await blink.auth.getValidToken()
await blink.auth.signOut()
```

## How Auth Interacts with Blink APIs

When signed in, the SDK attaches `Authorization: Bearer <JWT>` automatically. Most modules require auth. Public exceptions: analytics ingest, storage upload (add-only).

## Mobile

Expo and React Native need headless mode, a web browser and a storage adapter: `blink skills get auth --ref expo`.
