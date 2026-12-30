---
name: blink-people
description: The people of an app, a project and a workspace. Find, add, block, sign out, delete and export an app's users; invite people to a workspace or to one project, change their role, remove them, and use the invite link.
metadata:
  commands: "users"
---

# People: your app's users, a project's team, the workspace

Three groups of people, three commands:

| Who | Command |
|---|---|
| People who sign in to your app | `blink users` |
| People invited to one project by name, such as a freelancer | `blink project team` |
| People of the workspace, who see its projects | `blink workspace members` |

**Changes need a key with the permission `admin`.** Without it a command prints one link and stops with exit code 9. Show the user the link. When they have allowed it, run the same command again.

A person is named by their id or their email.

## Your app's users

```bash
blink users list                                      # last seen first, 20 a page
blink users list --search ana --fields email,name     # among everybody, by id, name or email
blink users list --blocked --json                     # { people, total, next_cursor }
blink users get ana@acme.dev --fields all
```

These are your user's customers. **Names and emails are left out until you ask for them with `--fields`**, so ask only for what the task needs. `status` is `verified`, `unverified`, `waiting` (added, never came), `gone` or `unknown`. The next page: `--cursor <next_cursor>`.

```bash
blink users add ana@acme.dev --name Ana               # emails them a link to choose a password
blink users add --json                                # a test account: its password is in this answer only
blink users password-link ana@acme.dev                # at most 3 an hour for one person
blink users verify ana@acme.dev
blink users sign-out ana@acme.dev                     # everywhere, from their next request
blink users block ana@acme.dev                        # signs them out too; undo it with unblock
blink users delete ana@acme.dev --yes                 # their account and their row in the users table
blink users export --out people.csv                   # everybody, in a file only you can read
```

Deleting can't be undone, so ask the user first. To test sign-in, add a test account instead of inventing an address: nobody receives email for it.

To read or change other columns of the `users` table, use `blink db query`. How people sign in is in `blink skills get auth`.

## The workspace

```bash
blink workspace members                               # reading needs no permission
blink workspace invite ana@acme.dev,bo@acme.dev --role member
blink workspace invites
blink workspace resend-invite ana@acme.dev
blink workspace cancel-invite ana@acme.dev
blink workspace role ana@acme.dev viewer
blink workspace remove ana@acme.dev --yes
```

`admin` manages people and settings, `member` works on projects, `viewer` looks. Only the owner changes roles and invites admins. Members are free on every plan. Invitations are limited each day: 5 on Free, 200 on a paid plan.

```bash
blink workspace invite-link                           # the link, or that it is off
blink workspace invite-link --role viewer             # turn it on, or change what it gives
blink workspace invite-link --new                     # the old link stops working
blink workspace invite-link --off
```

Whoever has the link can join, so never put it into code, a commit or a public page.

```bash
blink workspace rename "Acme" --slug acme
blink workspace logo ./logo.png
blink workspace hand-over ana@acme.dev                # the owner agrees on one page
blink workspace delete --confirm "Acme"
```

Handing over gives away everything in the workspace, so no key is enough: the command prints one link where the owner agrees, and stops with exit code 9. Add `--wait` to wait for them.

Deleting can't be undone and takes the workspace's name instead of `--yes`. Run it only when the user asked for exactly that.

## One project

```bash
blink project team list
blink project team invite ana@acme.dev --role admin   # may change the project and use its credits
blink project team role ana@acme.dev user
blink project team remove ana@acme.dev --yes
blink project update --workspace-access restricted    # only people invited by name (Business plan)
blink project move --to wsp_xxx                       # a person agrees on one page
```

`invite` without `--role admin` only emails a link to the app, and needs the app to be public or live.
