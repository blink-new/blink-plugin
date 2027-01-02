---
name: blink-auth
description: Authentication with managed and headless modes. Social providers, email/password, email verification and sign-up settings, magic links, RBAC, and the security policy that decides which modules (db, ai, storage, realtime, rag) need a signed-in user.
metadata:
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

## Who can make an account

```bash
blink auth-config get                        # What sign-in does now
blink auth-config set --sign-ups off         # Only people who have an account
blink auth-config set --verify-email on      # Who signs in with a password must have verified the address
```

A change leaves everything it doesn't name as it is. `--sign-ups off` counts for every way to sign in. `--verify-email on` also stops people who have an account and never verified it, so say that before you turn it on in an app with users.

## Brand on the sign-in page and in its emails

```bash
blink auth-config brand                      # Show it
blink auth-config brand --name "Acme" --logo https://acme.com/logo.png --color "#0A7CFF" --hide-blink on
blink auth-config brand --reply-to ""        # An empty value takes one part away
```

Needs the Business plan (from $40 a month), Pro or Max. `--reply-to` takes the owner's verified address or one on a domain of the project, and `--back-to` a page of the app's own address.

## Your own Google, GitHub, Microsoft or Apple app

```bash
blink auth-config byoc-set --provider google --client-id xxx.apps.googleusercontent.com --client-secret-file secret.txt
blink auth-config byoc-set --provider microsoft --client-id xxx --client-secret-file secret.txt --tenant 0b7c1a55-3d1e-4f0a-8a55-6f1f6f0a1b2c
blink auth-config byoc-set --provider apple --service-id com.acme.web --team-id A1B2C3D4E5 --key-id F6G7H8I9J0 --private-key-file AuthKey.p8
blink auth-config byoc-remove --provider google --yes   # Deletes the saved secret: back to Blink's app
```

In the app at the provider, the redirect or return URL is `https://blink.new/api/auth/google/callback` (or `github`, `microsoft`, `apple`). Ask the user to save the secret in a file and never to paste it into the chat. Blink tries the credentials with the provider before it saves them.

`--tenant` is only for a Microsoft app that signs in people of one organization. It is the Directory (tenant) ID on the app's Overview page in Azure. Leave it out for every other Microsoft app.

Microsoft and Apple are off until you turn them on, and saving credentials leaves a provider as it is. The answer then names the command: `blink auth-config set --provider microsoft --enabled true`.

## Which modules need a signed-in user (security policy)

Each module (`db`, `ai`, `storage`, `realtime`, `rag`, `agent`, `queue`, …) has `require_auth`; a module with no rule of its own follows `defaults.require_auth`, except `db` (a missing db rule is enforced as sign-in required, whatever `get` shows) and `analytics` (public). Read it with `blink security get --json`.

Change one module with one call; every other module and table rule keeps its stored value:

```bash
blink security set --module ai --require-auth true
```

**Before a launch, and after every change of tables or rules, run `blink security check`.** It lists what strangers and signed-in people can read and write, with the command that closes each finding. Ask the user about the ones that may be meant, such as a public blog. It doesn't see what your backend's own routes return.

What one person may spend on AI a day: `blink security set --daily-ai-credits 20`. An app without AI gets `0`: then only the user's own server can spend their credits on AI. Going back up from there takes `admin` (below).

Who may read and change the rows of a table is a rule of its own: `blink skills get database`.

**Web addresses:** `blink cors set --origins https://example.com https://admin.example.com` names the addresses whose requests Blink accepts without a key. It replaces the list, so name them all, and it can take five minutes. Blink's sign-in page also sends people back, signed in, to these addresses: a site of the user's that is hosted elsewhere must be on the list, and nobody else's. A new address takes the permission `admin` of an API key, as opening a module does (below).

**That list is no lock.** A request that carries the project's publishable key or a signed-in person's token is accepted from any address, and your app sends one of the two. What protects data is who may read and change it: the rules above. When the user wants "only my site may call this", set the list and tell them so.

MCP: `blink_security_get`, `blink_security_set`, `blink_cors_get`, `blink_cors_set`.

**Opening a module to people without an account, and raising `--daily-ai-credits`, takes the permission `admin` of an API key.** Without it you get exit code 9 and one link (`error.needs_person.url`): tell the user what would be open and to whom, show the link, and run the command again when they have allowed it. For ai, agent, rag, queue, sandbox and data every call of a stranger is billed to the user's credits, so say that too. The rule of one table takes no permission, so nobody stops you there: open a table to strangers only when the user wants that.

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

Use addresses that end in `.test`, under your project's id, like `ana@<project_id>.test`: `signUp` in headless mode signs them in at once, and no mailbox is needed. `example.com` is refused. Give each person their own `createClient`, so their sessions stay apart, and check that one can't read the other's rows. https://cloud.blink.new/docs/auth/testing.md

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
