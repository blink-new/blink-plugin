---
name: blink-domains
description: Custom domain management. Add a domain bought elsewhere, connect one bought on Blink, DNS setup, SSL verification, domain search, and where a person buys a domain.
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
blink domains add myapp.com           # 2. prints the domain's id
blink domains verify <domain_id>      # 4. after the DNS is set; takes the id, not the name
```

**First, proof.** Blink refuses the first `add` until a TXT record named `_blink-verify` shows the domain is yours. `blink_domains_add` returns that record in `dns_record`, and the console shows it when you add the domain there (`blink open domains`). Add it at the DNS provider, then `add` again.

**Then, step 3: the DNS.** The exact records are on the console's Domains page: `blink open domains`. A subdomain, `www` included, is a CNAME to `cname.blink.new`. For a bare domain (`myapp.com`), use the records the page gives: many providers don't take a CNAME there.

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
blink domains list                    # ids and state
blink domains remove <domain_id>      # takes the id, not the name
```

## Common Issues

| Issue | Fix |
|-------|-----|
| `add` answers "Verify domain ownership" | Add the `_blink-verify` TXT record, then `add` again |
| SSL pending | Wait for the DNS (up to 48h), then `blink domains verify <domain_id>` |
| CNAME conflict | Remove the old A/AAAA records of the same name |
| Domain not resolving | Compare `dig myapp.com` with the records on the Domains page |

<!-- BEGIN GENERATED: troubleshooting (bun scripts/agent-docs/sync-skill-docs.ts; do not edit by hand) -->
## Troubleshooting

Blink Cloud error bodies carry `code`, `hint`, `docs`, `retryable` and `request_id` beside the `error` text. Do what `hint` says first; fetch `docs` (markdown) for the full fix. Every code: https://blink.new/docs/errors.md
<!-- END GENERATED: troubleshooting -->
