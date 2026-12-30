---
name: blink-notifications
description: Send emails (HTML/text, attachments, cc/bcc), SMS messages, and manage phone numbers for AI calling. Platform-provided — no API keys needed.
metadata:
  short: "Email, SMS, phone numbers"
  commands: "notify sms phone email"
---

## Getting Started

```bash
# Send email
blink notify email user@example.com "Welcome!" "<h1>Hello</h1>"

# Send SMS
blink sms send +15551234567 "Your code is 123456"

# List phone numbers
blink phone list

# Buy a phone number
blink phone buy --area-code 415
```

## MCP Tools

| Tool | Description |
|------|-------------|
| `blink_notify_email` | Send email with HTML/text, attachments, cc/bcc |
| `blink_sms_send` | Send SMS message |
| `blink_phone_list` | List owned phone numbers |
| `blink_phone_buy` | Buy the first number available (`country`, `areaCode`); charges credits at once |
| `blink_phone_release` | Release a phone number permanently (stops billing) |

## Email

No setup required — built into Blink. From address auto-generated as `noreply@{projectId}.blink-email.com`.

```typescript
const { success, messageId } = await blink.notifications.email({
  to: 'customer@example.com',
  subject: 'Order shipped!',
  html: '<h1>Your order is on the way</h1>',
  text: 'Your order is on the way',
})
```

### Full Options

```typescript
await blink.notifications.email({
  to: ['team@example.com', 'manager@example.com'],
  replyTo: 'support@mycompany.com',
  cc: 'accounting@mycompany.com',
  bcc: 'archive@mycompany.com',
  subject: 'Invoice #12345',
  html: '<h2>Invoice Ready</h2><p>See attached.</p>',
  text: 'Invoice Ready. See attached.',
  attachments: [{
    url: 'https://storage.example.com/invoices/12345.pdf',
    filename: 'Invoice-12345.pdf',
    type: 'application/pdf'
  }]
})
```

### Email Options

| Option | Type | Required | Description |
|--------|------|----------|-------------|
| `to` | string \| string[] | Yes | Recipient(s) |
| `subject` | string | Yes | Subject line |
| `html` | string | Yes* | HTML content |
| `text` | string | Yes* | Plain text fallback |
| `replyTo` | string | No | Reply-to address |
| `cc` | string \| string[] | No | CC recipients |
| `bcc` | string \| string[] | No | BCC recipients |
| `attachments` | array | No | File attachments (url + filename) |

*Either `html` or `text` required (both recommended for deliverability)

### From your own domain

Emails come from `noreply@<8 letters>.blink-email.com` until the project has an email domain. That needs the Business plan (from $40 a month), Pro or Max, and can cost credits once. Tell the user the price first: the command says it and does nothing without `--yes`.

```bash
blink email domains add example.com --from hello@example.com --name "Acme"   # the price, then the DNS records
blink email domains set-dns example.com                                      # one link: a person signs in at the DNS provider, which adds them
blink email domains records example.com                                      # or add them by hand; which were found
blink email domains verify example.com --wait                                # until it is verified
blink email senders add support@example.com --name "Acme support"
blink email senders set support@example.com --default                        # sign-in emails come from it too
blink email test --to you@example.com                                        # three an hour
blink email look set --brand-name "Acme" --logo ./logo.png --on              # how sign-in emails look
```

### Did it arrive?

```bash
blink email sent --problems                                  # what did not arrive in the last 30 days, and why
blink email sent --problems --fields status,reason --json    # without addresses
```

The addresses belong to the app's users. Ask only for the fields you need, and don't copy them anywhere.

## SMS

```bash
blink sms send +15551234567 "Your verification code is 847291"
```

Or call `blink_sms_send`. The SDK has no SMS method: send from your server with `POST https://core.blink.new/api/v1/sms/send` and your workspace key.

## Phone Numbers

Phone numbers are required for AI calling (see `blink skills get ai`) and SMS. One costs 25 credits a month, more in some countries, and the first month is charged at once. It needs a paid plan. Ask the user before you buy.

```bash
# List available numbers
blink phone list

# Buy a number in a specific area code
blink phone buy --area-code 415

# Buy any available number
blink phone buy
```

## Best Practices

1. **Always include both HTML and text** for email deliverability
2. **Use `replyTo`** instead of custom `from` address
3. **Validate email format** before sending
4. **Phone numbers use E.164 format** — `+1` prefix for US numbers
