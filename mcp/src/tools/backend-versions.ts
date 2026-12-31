import { writeFileSync } from 'node:fs'
import { z } from 'zod'
import { appAnswer, appRequest, fileNameIn } from '../lib/api.js'
import { confirmed, confirmInput } from '../lib/confirm.js'
import { addWithProof } from '../lib/dns-proof.js'
import { fileToWrite } from '../lib/project-folder.js'
import { askUntil, waitInput } from '../lib/wait-until.js'
import { at } from '../shared/api-path.js'

const deploys = (projectId: string) => at`/api/v1/projects/${projectId}/backend/deploys`
const backend = (projectId: string) => at`/api/project/${projectId}/backend`
const deployId = z.string().regex(/^bdp_[\w-]+$/, 'The id of a backend deploy starts with bdp_. blink_backend_deploys lists them')

interface ApiDomain { id: string; hostname: string; status: string; ssl_status: string | null }
const serves = (d: ApiDomain) => d.status === 'active' && d.ssl_status === 'active'

async function findDomain(projectId: string, hostname: string): Promise<ApiDomain> {
  const { domains } = await appRequest(`${backend(projectId)}/domains`) as { domains: ApiDomain[] }
  const found = domains.find((d) => d.id === hostname || d.hostname === hostname.trim().toLowerCase())
  if (!found) throw new Error(`${hostname} is no address of this backend${domains.length ? ` (it has ${domains.map((d) => d.hostname).join(', ')})` : ''}. Add it with action: "add".`)
  return found
}

export const backendVersionTools = {
  blink_backend_deploys: {
    description: 'List the last 20 backend deploys: id, time, what deployed it, and whether its files are kept.',
    inputSchema: z.strictObject({ projectId: z.string() }),
    execute: async ({ projectId }: { projectId: string }) => appRequest(deploys(projectId)),
  },
  blink_backend_redeploy: {
    description: 'Put an earlier backend deploy live again, from the files Blink kept. First call it with planOnly: true and tell the user which files change and which variables have no value. The database and the environment variables stay. A failed build changes nothing. It can take up to 5 minutes: if the call times out, look at blink_backend_status before you call again.',
    inputSchema: z.strictObject({ projectId: z.string(), deployId, planOnly: z.boolean().optional().describe('Only say what would change') }),
    execute: async (input: { projectId: string; deployId: string; planOnly?: boolean }) =>
      appRequest(`${deploys(input.projectId)}/${encodeURIComponent(input.deployId)}`, input.planOnly ? {} : { method: 'POST' }),
  },
  blink_backend_download: {
    description: "Save the source of a backend deploy as a ZIP in the project's folder on this computer. Never overwrites a file. It holds no environment variables.",
    inputSchema: z.strictObject({ projectId: z.string(), deployId: deployId.optional().describe('Default: the newest'), file: z.string().optional().describe('Where to save it, inside the project') }),
    execute: async (input: { projectId: string; deployId?: string; file?: string }) => {
      const named = input.file && await fileToWrite(input.file)
      const res = await appAnswer(`${deploys(input.projectId)}/download${input.deployId ? `?deployId=${encodeURIComponent(input.deployId)}` : ''}`)
      const bytes = Buffer.from(await res.arrayBuffer())
      const file = named || await fileToWrite(fileNameIn(res) ?? 'backend.zip')
      writeFileSync(file, bytes, { flag: 'wx', mode: 0o600 })
      return { file, bytes: bytes.length }
    },
  },
  blink_backend_set: {
    description: "Turn the backend off or on again, or let only the CLI, MCP and API deploy it (so the Blink builder's copy never replaces it). Off stops its API, webhooks and jobs; code, variables and data stay. On starts the code that ran last. Both can take a minute until they count everywhere.",
    inputSchema: z.strictObject({ projectId: z.string(), enabled: z.boolean().optional(), cliDeploysOnly: z.boolean().optional(), ...confirmInput }),
    execute: async (input: { projectId: string; enabled?: boolean; cliDeploysOnly?: boolean; confirm?: boolean }) => {
      if (input.enabled === undefined && input.cliDeploysOnly === undefined) throw new Error('Say what to change: enabled or cliDeploysOnly.')
      if (input.enabled === false) confirmed('This turns off the backend: its API, webhooks and jobs stop until it is turned on again.', input)
      const path = backend(input.projectId)
      return {
        ...(input.cliDeploysOnly !== undefined && await appRequest(path, { method: 'PATCH', body: { cli_deploys_only: input.cliDeploysOnly } }) as object),
        ...(input.enabled !== undefined && { enabled: input.enabled, ...(await appRequest(path, { method: input.enabled ? 'POST' : 'DELETE' }) as object) }),
      }
    },
  },
  blink_backend_domain: {
    description: "The backend's own address, such as api.example.com: list, add, verify or remove it. add answers the DNS records to set, or added: false with a TXT record that proves the domain is the user's. verify says whether it answers with its certificate.",
    inputSchema: z.strictObject({ projectId: z.string(), action: z.enum(['list', 'add', 'verify', 'remove']), hostname: z.string().optional().describe('For all but list'), ...waitInput('it answers (verify)'), ...confirmInput }),
    execute: async (input: { projectId: string; action: string; hostname?: string; waitSeconds?: number; confirm?: boolean }) => {
      const path = `${backend(input.projectId)}/domains`
      if (input.action === 'list') return appRequest(path)
      const hostname = input.hostname
      if (!hostname) throw new Error(`Name the address in hostname to ${input.action} it.`)
      if (input.action === 'add') return addWithProof(path, { hostname }, hostname, 'blink_backend_domain')
      const domain = await findDomain(input.projectId, hostname)
      const one = `${path}/${encodeURIComponent(domain.id)}`
      if (input.action === 'verify') {
        const check = async () => { const answer = await appRequest(one, { method: 'POST' }) as { domain?: ApiDomain }; return answer.domain ?? domain }
        const now = await askUntil(check, serves, input.waitSeconds)
        return { serves: serves(now), ...now }
      }
      confirmed(`https://${domain.hostname} stops answering, and apps that call it fail. The backend goes on at its Blink address.`, input)
      await appRequest(one, { method: 'DELETE' })
      return { removed: true, hostname: domain.hostname }
    },
  },
}
