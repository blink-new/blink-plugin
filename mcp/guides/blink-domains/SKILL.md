---
name: blink-domains
description: Custom domain management. Add a domain bought elsewhere, connect one bought on Blink, buy, renew or move one with the card on file, DNS records, SSL verification, and domain search.
metadata:
  short: "Domains"
  commands: "domains purchases"
---

## MCP Tools

`blink_domains_list` · `blink_domains_add` · `blink_domains_verify` · `blink_domains_remove` · `blink_domains_search` · `blink_domains_purchase` · `blink_domains_connect` · `blink_domains_my`

The newest MCP server also has tools to renew and move a domain, for its owner, its settings and its DNS records.

## Which command

| The domain | Do this |
|---|---|
| Bought elsewhere (GoDaddy, Namecheap, ...) | `blink domains add` / `blink_domains_add`, then set its DNS |
| Bought on Blink | `blink domains connect` / `blink_domains_connect`. Blink sets the DNS |
| Not bought yet | Search, then `blink domains buy` / `blink_domains_purchase` |

Adding or buying a domain needs the Starter plan or higher.

## Add a domain bought elsewhere

```bash
blink deploy --prod                   # 1. the site has to be live (Starter plan or higher)
blink domains cost myapp.com          # 2. what it costs in credits on this plan. Tell the user first
blink domains add myapp.com           # 3. prints the DNS records
blink domains verify myapp.com --wait # 5. until https://myapp.com opens with its certificate, up to an hour
```

**First, proof.** Blink refuses the first `add` until a TXT record named `_blink-verify` shows the domain is yours. `blink domains add` prints that record, and `blink_domains_add` returns it in `dns_record`. Add it at the DNS provider, then `add` again.

**Then, step 4: the DNS.** `blink domains set-dns myapp.com` finds out who runs it, such as GoDaddy or Cloudflare. Where a person can sign in there and let it add the records, you get one link for them (exit code 9). Show it to the user, then run the same command again, or pass `--wait`. Where that doesn't work, it prints the records to add by hand.

`blink domains records myapp.com` prints them again at any time. Many providers take no CNAME at a bare domain (`myapp.com`): `blink domains use-www myapp.com on` lets the site live at `www.myapp.com`, sends people there from the bare domain, and prints the records for that.

The certificate comes by itself once the DNS is right. That is usually minutes, and up to 48 hours.

## Buy a domain

```bash
blink domains search myapp.com        # is it free, what it costs, and myapp under other endings
blink domains buy myapp.com           # the price; at a terminal it asks, then buys
blink domains buy myapp.com --yes --max-price 14.30 --connect --wait   # buys it and points it at the project
```

`blink_domains_purchase` does the same: the first call gives the price and a `requestId`, the second one buys. An older MCP server answers with a page to buy it on instead.

- **Ask the user first.** Tell them the price and buy only when they agree. Pass that price as `--max-price` (`maxPriceUsd`).
- **It pays with the card on file.** The card is charged only when the registry has issued the domain.
- **A person may be needed once:** to allow this key to buy, to type in who the domain belongs to, or to pay when there is no card. The command prints one link for it. Show it to the user; with `--wait` the command goes on by itself.
- **Never make the owner up.** The registrar checks the email, and a wrong owner can lose the domain. When the user gave you the details: `blink domains contact set --file contact.json`.
- **The owner gets an email from the registrar.** Its link has to be opened within 15 days, or the domain goes offline. Tell the user. `blink domains owner myapp.com` shows whether it happened, `--resend` sends it again.
- **Another owner's address is a person's step.** `blink domains owner myapp.com --email <address>` gives the page for it, and so does `contact set` once a contact is saved.
- **`in_review`** means that the registry looks at the order itself, which can take days. Nothing is charged until it is done. `blink domains check myapp.com` asks the registry now.
- **Not wanted after all?** `blink purchases list` shows what waits for a person, and `blink purchases cancel <id>` calls it off.

```bash
blink domains connect myapp.com       # or a subdomain: app.myapp.com
blink domains my                      # every domain bought on Blink, and what is on its way
```

If another project uses the domain, `connect` takes it off that project. It asks first, and a script needs `--yes` (`moveFromOtherProject: true` in the tool). Ask the user before you pass it.

## Keep, move and change a domain you hold on Blink

```bash
blink domains renew myapp.com         # one more year now; with auto-renew on it happens by itself
blink domains auto-renew myapp.com off
blink domains transfer-in other.com   # from another registrar; asks for the transfer code
blink domains transfer-out myapp.com  # emails the code to the domain's owner, never to you
blink domains dns list myapp.com
blink domains dns add myapp.com TXT @ "v=spf1 include:_spf.google.com ~all"
blink domains dns update myapp.com A api 203.0.113.7
```

Before `transfer-in`, the user unlocks the domain at its current registrar and gets the transfer code there. Pipe it in with `--code-stdin`; never write it into a command or a chat. A wrong DNS record can take the site or its mail down, so look at the list first and say what you change.

## Manage domains

```bash
blink domains list                    # state, certificate, and where each sends people
blink domains main myapp.com          # www.myapp.com sends people here. Both have to be on the project and work
blink domains main myapp.com --off    # both open the site
blink domains remove myapp.com --yes
```

## Common Issues

| Issue | Fix |
|-------|-----|
| `add` asks for proof that the domain is yours | Add the `_blink-verify` TXT record it gives, then `add` again |
| SSL pending | Wait for the DNS (up to 48h), then `blink domains verify myapp.com --wait` |
| CNAME conflict | Remove the old A/AAAA records of the same name |
| The site opens for some people and not for others | Another address answers beside Blink's, also while the domain is active: `blink domains verify myapp.com` names the record to delete and where (`dns_issues` in the answer of `blink_domains_verify`). At GoDaddy it can be the domain's Forwarding, at Namecheap a URL Redirect Record |
| Domain not resolving | Compare `dig myapp.com` with `blink domains records myapp.com` |
