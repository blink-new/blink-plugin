---
name: blink-domains
description: Custom domain management. Add a domain bought elsewhere, connect one bought on Blink, DNS setup, SSL verification, domain search, and where a person buys a domain.
metadata:
  short: "Domains"
  commands: "domains"
---

## MCP Tools

`blink_domains_list` · `blink_domains_add` · `blink_domains_verify` · `blink_domains_remove` · `blink_domains_search` · `blink_domains_purchase` · `blink_domains_connect` · `blink_domains_my`

## Which command

| The domain | Do this |
|---|---|
| Bought elsewhere (GoDaddy, Namecheap, ...) | `blink domains add` / `blink_domains_add`, then set its DNS |
| Bought on Blink | `blink domains connect` / `blink_domains_connect`. Blink sets the DNS |
| Not bought yet | Search, then give the user the page to buy it |

Adding or buying a domain needs the Starter plan or higher.

## Add a domain bought elsewhere

```bash
blink deploy --prod                   # 1. the site has to be live
blink domains cost myapp.com          # 2. what it costs in credits on this plan. Tell the user first
blink domains add myapp.com           # 3. prints the DNS records
blink domains verify myapp.com --wait # 5. until https://myapp.com opens with its certificate, up to an hour
```

**First, proof.** Blink refuses the first `add` until a TXT record named `_blink-verify` shows the domain is yours. `blink domains add` prints that record, and `blink_domains_add` returns it in `dns_record`. Add it at the DNS provider, then `add` again.

**Then, step 4: the DNS.** `blink domains records myapp.com` prints the exact records again at any time. Many providers take no CNAME at a bare domain (`myapp.com`): `blink domains use-www myapp.com on` lets the site live at `www.myapp.com`, sends people there from the bare domain, and prints the records for that.

The certificate comes by itself once the DNS is right. That is usually minutes, and up to 48 hours.

## Buy a domain

```bash
blink domains search myapp            # what is free, and its price
blink domains purchase myapp.com      # opens the page to buy it; --print only prints the address
```

**Only a person can buy.** A domain needs its owner's contact details and a card payment, so neither the command nor `blink_domains_purchase` buys anything: they give the page's address. Hand it to the user. Once it is paid for:

```bash
blink domains connect myapp.com       # or a subdomain: app.myapp.com
blink domains my                      # every domain bought on Blink
```

If another project uses the domain, `connect` takes it off that project. It asks first, and a script needs `--yes` (`moveFromOtherProject: true` in the tool). Ask the user before you pass it.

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
| Domain not resolving | Compare `dig myapp.com` with `blink domains records myapp.com` |
