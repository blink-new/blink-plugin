---
name: blink-builder
description: The Blink app builder from a terminal. Send its agent a prompt, wait for the build, answer its questions, read or download the source it saved, and go back to a saved version. For apps made on blink.new, not for code you write yourself.
metadata:
  commands: "build source versions"
---

# The Blink app builder

On blink.new a person describes an app and Blink's own agent builds it. These commands drive that agent and read what it saved. If you write the code yourself, you need none of this: use `blink skills get deploy`.

## Ask for a change

```bash
blink build prompt "add a dark mode toggle" --wait         # waits until it is done or asks something
blink build prompt "match this design" --attach https://example.com/mock.png --wait
blink build prompt "plan a billing page" --plan            # a plan, no build
```

A build spends the workspace's credits. Without `--wait` the command returns at once; follow it with `blink build watch`.

```bash
blink build status                        # idle, running, completed, stopped, errored or paused_hitl
blink build errors                        # errors in the preview
blink build stop
```

`paused_hitl` means the builder asks a question:

```bash
blink build answer --show                 # the question and its options
blink build answer --defaults             # take what it suggests
blink build answer --answers '{"style":"dark"}'
```

## Read the source

```bash
blink source ls                           # the files, as last saved
blink source cat src/App.tsx
blink source pull ./my-app                # all of it, into a folder
blink source log                          # saved versions, newest first
```

`ls`, `cat` and `pull` take `--ref <version id or commit>` for an older version.

## Versions

```bash
blink versions list
blink versions save --message "before the redesign"
blink versions restore <version_id> --yes
```

MCP: `blink_versions_list` · `blink_versions_save` · `blink_versions_restore`

A restore changes the files in the builder, not the live site. `blink hosting activate` publishes the builder's version. It replaces what `blink deploy --prod` uploaded, so ask the user first. To take the live site back to an earlier deploy, use `blink rollback`.
