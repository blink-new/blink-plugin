import { z } from 'zod'
import { appRequest } from '../lib/api.js'
import { refuseToReplaceSite } from '../lib/deployments.js'
import { at } from '../shared/api-path.js'

const replacingInput = z.object({
  projectId: z.string(),
  replaceDeployedSite: z.boolean().optional().describe('true replaces a site sent with `blink deploy --prod` by the Blink builder\'s version. Ask the user first'),
})
type ReplacingInput = z.infer<typeof replacingInput>

export const hostingTools = {
  blink_hosting_status: {
    description: 'Check hosting status — billing state, tier, production URL. Note: status="inactive" does NOT mean the site is down — a CLI-deployed project can be fully live while showing inactive (billing lifecycle not started).',
    inputSchema: z.object({ projectId: z.string() }),
    execute: async ({ projectId }: { projectId: string }) =>
      appRequest(at`/api/project/${projectId}/hosting/status`),
  },
  blink_hosting_activate: {
    description: 'Turn hosting on for a project built in the Blink builder (blink.new) and publish the version saved there. Needs the Starter plan or higher. Never needed after `blink deploy --prod`: that site is live already, and this would replace it, so it is refused unless replaceDeployedSite is true.',
    inputSchema: replacingInput,
    execute: async ({ projectId, replaceDeployedSite }: ReplacingInput) => {
      await refuseToReplaceSite(projectId, replaceDeployedSite)
      return appRequest(at`/api/project/${projectId}/hosting/activate`, { method: 'POST', body: {} })
    },
  },
  blink_hosting_deactivate: {
    description: 'Deactivate hosting — takes the site offline and stops billing',
    inputSchema: z.object({ projectId: z.string() }),
    execute: async ({ projectId }: { projectId: string }) =>
      appRequest(at`/api/project/${projectId}/hosting/deactivate`, { method: 'POST', body: {} }),
  },
  blink_hosting_reactivate: {
    description: "Turn hosting on again after it was deactivated: billing restarts and the Blink builder's version is published. Needs the Starter plan or higher. Refused when it would replace a site sent with `blink deploy --prod`, unless replaceDeployedSite is true.",
    inputSchema: replacingInput,
    execute: async ({ projectId, replaceDeployedSite }: ReplacingInput) => {
      await refuseToReplaceSite(projectId, replaceDeployedSite)
      return appRequest(at`/api/project/${projectId}/hosting/reactivate`, { method: 'POST', body: {} })
    },
  },
}
