---
name: blink-storage
description: File storage for an app. Upload with progress, public and private files, links, download, move, rename and delete, from the SDK and from the CLI.
metadata:
  short: "File uploads"
  commands: "storage"
---

## MCP Tools

| Tool | Description |
|------|-------------|
| `blink_storage_list` | List files in project storage with optional path prefix |
| `blink_storage_url` | Get a link to a stored file: permanent for a public one, 15 minutes for a private one |
| `blink_storage_delete` | Delete a file from storage |

## Getting Started

Your `blink login` or `BLINK_API_KEY` is enough; no other key. Say with every upload who can read the file:

```bash
blink storage upload ./logo.png --public --path images/        # anyone who has its link, which stays the same
blink storage upload ./contract.pdf --private --path contracts/ --json   # save data.path; ask for a link each time you show it
blink storage url _private/contracts/<stored-name>.pdf         # a link that works for 15 minutes
```

`--path` is a folder; Blink names the file. An upload that says neither is public today and private from March 1, 2027 on.

```bash
blink storage list images/                                     # one folder
blink storage list images/ --recursive                         # everything below it; --limit and --page for a long list
blink storage download images/<stored-name>.png ./logo.png
blink storage move images/<stored-name>.png archive/           # a path that ends in / is a folder
blink storage rename images/<stored-name>.png logo.png         # a public file becomes logo-<random>.png
blink storage make-private images/<stored-name>.png            # moves it under _private/; make-public goes back
blink storage delete images/<stored-name>.png                  # asks first; --yes in a script
blink storage delete images/2024/ --recursive                  # a whole folder: says how many files that is
```

A public file's link is its path. Moving, renaming or making it private ends that link, so change what your app has saved. Deleted files can't be brought back: ask the user before you pass `--yes`.

## Auth Requirements


| Operation    | Auth Required | Notes                          |
| ------------ | ------------- | ------------------------------ |
| `upload()`   | ❌ No          | Add-only (no overwrite). Private unless you pass `{ public: true }` |
| `download()` | ✅ Yes         | Signed URL                     |
| `remove()`   | ✅ Yes         | Requires JWT                   |


## Upload

```typescript
const { publicUrl } = await blink.storage.upload(
  file,
  `uploads/${Date.now()}.${file.name.split('.').pop()}`,
  { onProgress: (percent) => console.log(`${percent}%`) }
)
```

SDK auto-detects file type from content and corrects the extension. Uploads are **add-only** — duplicate paths return `409`. Use timestamps or random IDs for uniqueness.

A file is **private** by default: `publicUrl` then works for 15 minutes, so save `path` and ask for a new link with `download(path)`. Pass `{ public: true }` for what every visitor sees (avatars, logos): that `publicUrl` is permanent. From the CLI, say `--public` or `--private`.

## Download

```typescript
const { downloadUrl, filename } = await blink.storage.download('images/photo.jpg')
window.open(downloadUrl, '_blank')

// Custom filename
const { downloadUrl } = await blink.storage.download('images/photo.jpg', {
  filename: 'my-photo.jpg',
})
```

## Remove

```typescript
await blink.storage.remove('uploads/file1.jpg')
await blink.storage.remove('file1.jpg', 'file2.jpg', 'file3.png')  // multiple
```

## Common Patterns

### Avatar Upload

```typescript
const handleAvatarUpload = async (file: File) => {
  const { publicUrl } = await blink.storage.upload(
    file,
    `avatars/${user.id}-${Date.now()}.${file.name.split('.').pop()}`,
    { public: true } // saved in the profile, so the link must last
  )
  await blink.auth.updateMe({ avatar: publicUrl })
  return publicUrl
}
```

### Upload with Progress

```typescript
const [progress, setProgress] = useState(0)

const handleUpload = async (file: File) => {
  const { publicUrl } = await blink.storage.upload(
    file,
    `documents/${Date.now()}.${file.name.split('.').pop()}`,
    { onProgress: (percent) => setProgress(percent) }
  )
  return publicUrl
}
```

### For AI Image Input

Upload first to get an HTTPS URL with extension — required for AI vision.

```typescript
const { publicUrl } = await blink.storage.upload(photo, `photos/${Date.now()}.jpg`)
const { text } = await blink.ai.generateText({
  messages: [{ role: "user", content: [
    { type: "text", text: "What's in this image?" },
    { type: "image", image: publicUrl },
  ]}],
})
```

## URL Format

Use the URL Blink returns; don't build one yourself. A public file's URL is permanent. A private file's ends after 15 minutes, so save its `path` and ask again with `download(path)`.

## Common Errors


| Error          | Cause               | Fix                                                   |
| -------------- | ------------------- | ----------------------------------------------------- |
| 409 conflict   | Path already exists | Add timestamp/random ID                               |
| Invalid path   | Special characters  | Sanitize: `path.replace(/[^a-zA-Z0-9_\-\/\.]/g, '_')` |
| File too large | Exceeds limit       | Compress or split file                                |
