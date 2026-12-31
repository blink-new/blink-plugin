---
name: blink-billing
description: The Blink plan of a workspace and its bill. See, buy and raise the plan, pay it by the year, end it or keep it, list and pay invoices, see what was paid, set the billing email, address and tax ID, and put a card on file. Use when a call says a bigger plan is needed, when a payment failed, or when the user asks about cost, invoices, receipts or cards.
metadata:
  short: "Plan, invoices, cards"
  commands: "plan billing"
---

# Plan and bill

This spends the user's money. **Say the price and wait for their yes** before you pass `--yes`.

## See the plan

```bash
blink plan                    # today's plan, its credits, and what happens to it next
blink plan list               # the plans above it, at this workspace's own prices
```

Everybody in the workspace may read this. Credits left: `blink credits`.

## Buy a plan, or a bigger one

```bash
blink plan upgrade pro                                                 # the price only, when nobody can be asked
blink plan upgrade pro --yes --max-price 50                            # buys it
blink plan upgrade pro --yearly                                        # the same plan by the year
blink plan upgrade max --credits 1200 --yes --max-price 300 --json     # max and business come in sizes; without --credits, the size you have or the next one up
```

1. Run it without `--yes`. The answer has `quote.total_usd` (now), `quote.then` (from the next time on) and `next`, the exact command that buys it.
2. Tell the user both prices. After their yes, run `next`.

The new price is charged now and a new period starts today. Credits that are left come along, and so does the money for months of a paid year that have not begun. `--max-price` is the most the user agreed to: above it nothing is charged. A command that runs twice pays once.

Business has no seats to buy: everybody in the workspace is included. Only its owner starts it.

## When a person is needed

The command ends with exit code **9** and one link. Show the user the link, never a card form of your own, and never ask for a card number.

| Code | What the person does there |
|---|---|
| `KEY_PERMISSION_NEEDED` | allows this key to buy, or to see the bill, once |
| `PAYMENT_NEEDS_PERSON` | pays: there is no card on file, it was declined, or the bank asks |
| `PLAN_IN_BROWSER` | picks the plan in the money of their country (India, Brazil) |
| `PLAN_NEEDS_PERSON` | decides about the plan, as its owner |

Then run the same command again. With `--wait` it prints the link and goes on by itself.

## End it, or keep it

```bash
blink plan cancel --wait      # the owner decides on the page; then it says how the plan stands
blink plan resume --wait      # takes back a cancellation, a pause or a change that is on its way
```

No key ends a plan by itself. If the user asks for less than they have, this is the page too: give them the link and don't advise on it.

## Invoices and payments

```bash
blink billing invoices --json            # invoice_url, pdf_url and receipt_url of each
blink billing purchases                  # everything paid or refunded: plans, credits, domains
blink billing pay                        # the newest invoice that waits: the amount first
blink billing pay --yes --max-price 50
```

A plan whose last payment failed says `payment_due`, and can't be changed until that invoice is paid.

## Who the bill is made out to, and cards

```bash
blink billing email bills@acme.com
blink billing details --name "Acme GmbH" --add-tax-id eu_vat:DE123456789
blink billing details --line1 "Hauptstr. 1" --city Berlin --postal-code 10115 --country DE
blink billing cards                      # brand, last four digits, and which one pays
blink billing cards add --wait           # one link where a person types in a card
blink billing cards add --backup         # charged only when a renewal fails
```

Everything under `blink billing` belongs to the workspace's owner, whose key needs the permission `admin`; `pay` needs `buy`. An invoice that exists already does not change with new details.

## MCP

The newest MCP server has the same as tools: the plan and its price, buying it, the link for its owner, invoices and paying one, purchases, billing details and cards. A purchase takes two calls: the first gives the price and a `requestId`, the second one buys.
