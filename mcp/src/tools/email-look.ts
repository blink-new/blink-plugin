import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { z } from 'zod'
import { appRequest } from '../lib/api.js'
import { emailPath, loadEmailDomains, pickSender } from '../lib/email-domains.js'
import { fileToSend } from '../lib/project-folder.js'

const kind = z.enum(['magic_link', 'password_reset', 'email_verification'])
interface Look { enabled: boolean; brandName: string | null; logo: object | null; accentColor: string | null; footerText: string | null }
interface LookAnswer { saved: Look | null; defaults: { brandName: string } }
interface LookInput { projectId: string; brandName?: string; logo?: string; color?: string; footer?: string; on?: boolean; preview?: string }

const BLINKS: Look = { enabled: false, brandName: null, logo: null, accentColor: null, footerText: null }
const loadLook = (projectId: string) => appRequest(emailPath(projectId, 'email-branding')) as Promise<LookAnswer>
const lookOf = ({ saved }: LookAnswer): Look => ({ ...BLINKS, ...saved })
const orNone = (text: string) => (text === 'none' ? null : text)

const TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' }

/** Blink stores a copy; nothing shows it until the look is saved. */
async function logoFrom(projectId: string, asked: string): Promise<object | null> {
  if (asked === 'none') return null
  const path = emailPath(projectId, 'email-branding', 'logo')
  if (asked === 'icon') return (await appRequest(path, { body: { source: 'icon' } }) as { logo: object }).logo
  const type = TYPES[asked.split('.').pop()?.toLowerCase() ?? '']
  if (!type) throw new Error(`logo takes a PNG, JPEG or WebP file of the project, or icon, or none. ${asked} is none of them.`)
  const file = await fileToSend(asked)
  const form = new FormData()
  form.append('file', new Blob([new Uint8Array(readFileSync(file))], { type }), basename(file))
  return (await appRequest(path, { method: 'POST', form }) as { logo: object }).logo
}

async function saveLook(input: LookInput, now: LookAnswer): Promise<LookAnswer> {
  const next: Look = {
    ...lookOf(now), ...(input.on !== undefined && { enabled: input.on }),
    ...(input.brandName !== undefined && { brandName: orNone(input.brandName) }), ...(input.color !== undefined && { accentColor: orNone(input.color) }), ...(input.footer !== undefined && { footerText: orNone(input.footer) }),
  }
  if (input.logo !== undefined) next.logo = await logoFrom(input.projectId, input.logo)
  // Blink wants a name once the look is on; the one it would show anyway will do.
  if (next.enabled) next.brandName ??= now.defaults.brandName
  const { saved } = await appRequest(emailPath(input.projectId, 'email-branding'), { method: 'PUT', body: next }) as { saved: Look }
  return { ...now, saved }
}

export const emailLookTools = {
  blink_email_look: {
    description: "How the project's sign-in emails look: name, logo, button color, footer. With nothing else it answers the look now. What you leave out stays. on: false goes back to Blink's look and keeps this one. preview answers one of the emails as HTML and text; its link signs nobody in.",
    inputSchema: z.strictObject({
      projectId: z.string(), brandName: z.string().optional().describe("Or none, for the project's name"), logo: z.string().optional().describe("A PNG, JPEG or WebP file in the project up to 2 MB, or icon for the project's icon, or none"),
      color: z.string().optional().describe('Such as #1F6F4A, or none'), footer: z.string().optional().describe('Or none'), on: z.boolean().optional().describe('Use this look'), preview: kind.optional(),
    }),
    execute: async (input: LookInput) => {
      const now = await loadLook(input.projectId)
      const changes = [input.brandName, input.logo, input.color, input.footer, input.on].some((one) => one !== undefined)
      const answer = changes ? await saveLook(input, now) : now
      if (!input.preview) return answer
      return { ...answer, preview: await appRequest(emailPath(input.projectId, 'email-branding', 'preview'), { body: { type: input.preview, draft: lookOf(answer) } }) }
    },
  },
  blink_email_test: {
    description: "Send a test email. Without `to` it goes to the verified address of the person this key belongs to, sent the way the project's own code sends. With `to` it needs a verified email domain; ask the user before you send to anybody else. kind sends one of the sign-in emails with its look. Three an hour.",
    inputSchema: z.strictObject({ projectId: z.string(), to: z.string().optional(), from: z.string().optional().describe('Which sender. Default: the first one of the domain'), kind: kind.optional() }),
    execute: async (input: { projectId: string; to?: string; from?: string; kind?: string }) => {
      if (!input.to) {
        if (input.from || input.kind) throw new Error('from and kind need to: without it a short test goes to you, from the address the project sends from now.')
        return appRequest(emailPath(input.projectId, 'sent-emails'), { method: 'POST' })
      }
      const { domains } = await loadEmailDomains(input.projectId)
      const from = input.from ? pickSender(domains, input.from) : undefined
      const domain = from?.domain ?? domains.find((d) => d.status === 'active')
      if (!domain) throw new Error('This project has no verified email domain, so a test can only go to you: leave out to. Nothing was sent.')
      return appRequest(emailPath(input.projectId, 'email-domains', domain.id, 'test'), {
        body: { recipientEmail: input.to, ...(from && { senderId: from.sender.id }), ...(input.kind && { type: input.kind, draft: lookOf(await loadLook(input.projectId)) }) },
      })
    },
  },
}
