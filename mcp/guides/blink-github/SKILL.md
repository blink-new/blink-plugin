---
name: blink-github
description: GitHub through the Blink GitHub App. Clone repos, push code, open pull requests, create issues, check CI and call the GitHub REST API, with no personal access token.
metadata:
  commands: "github"
---

# Blink GitHub

Full GitHub access backed by a workspace GitHub App installation. Tokens are
short-lived (1h), minted just-in-time server-side — no personal access token,
no `gh auth login`, no secrets on disk.

## CLI

```bash
# Show all connected GitHub accounts (workspaces can link multiple)
blink github status

# Clone a repo (token is used for auth, stripped from .git/config after)
blink github clone owner/repo
blink github clone https://github.com/owner/repo.git --branch feat/x

# Print a short-lived token for scripting
blink github token --json | jq -r .token

# Multi-account: pick a specific installation
blink github clone owner/repo --account blink-new
blink github token --account my-employer-org
```

## A project of the Blink app builder and its repository

Only for apps made in the Blink app builder. A site you build on your own computer needs none of this: use git as always.

```bash
blink github link                              # Show the repository this project is linked to
blink github link acme/shop --branch main      # Every new version is pushed there from now on
blink github link acme/new-shop --create       # Make the repository first (private)
blink github push                              # Send the project's files now
blink github pull                              # Get GitHub's files into the project
blink github branches
blink github switch develop
blink github auto-push off
blink github unlink --yes                      # The repository stays as it is
```

When Blink can't reach the repository yet, `link` answers with one link for a person (exit code 9). It opens a page of Blink that names the repository and goes on to GitHub.

**When the GitHub sign-in behind the link has ended,** every one of these commands answers with one link too. Only the person who connected GitHub can renew it, with the same GitHub account, and the page says which one.

**What an API key needs:** the permission `admin` for `link`, `unlink`, `switch` and `auto-push`, because every new version follows them, and `accounts` for `push` and `pull`. Without it you get a link that asks for it, also with exit code 9; `--wait` waits and goes on. If both sides changed, `push` and `pull` stop and name the two ways on. `--force` overwrites one side, so ask the user first.

## REST API (connector exec)

```bash
# List repos
blink connector exec github /user/repos GET

# Get a specific repo
blink connector exec github /repos/owner/repo GET

# Create an issue
blink connector exec github /repos/owner/repo/issues POST \
  '{"title":"Bug report","body":"Steps to reproduce..."}'

# List open PRs
blink connector exec github /repos/owner/repo/pulls GET '{"state":"open"}'

# CI status (last 5 runs)
blink connector exec github /repos/owner/repo/actions/runs GET '{"per_page":5}'

# Read a file (returns base64-encoded content)
blink connector exec github /repos/owner/repo/contents/README.md GET
```

## MCP Tools

Use the `blink_connector_exec` tool with `provider: "github"`:

```json
{
  "tool": "blink_connector_exec",
  "provider": "github",
  "projectId": "proj_xxx",
  "endpoint": "/repos/owner/repo/issues",
  "httpMethod": "POST",
  "params": { "title": "Bug", "body": "Details..." }
}
```

## Prerequisites

Connect GitHub once: `blink connector connect github`. It prints one link; a person opens it, goes on to GitHub and installs the Blink app there.

The workspace links a GitHub App installation — not a personal OAuth token.
This means:
- Works on SSO/SAML-enforced orgs (no per-token SSO dance)
- Short-lived 1h tokens — no long-lived secrets
- Revoke by uninstalling the App; no keys to rotate manually
- Multi-account: link your personal account + work orgs independently
