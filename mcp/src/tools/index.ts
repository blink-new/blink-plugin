// Every tool the server registers. A tool left out here does not exist for anyone.
import { guideTools } from './guide.js'
import { projectTools } from './project.js'
import { envTools } from './env.js'
import { backendTools } from './backend.js'
import { databaseTools } from './database.js'
import { dataSpaceTools } from './data-spaces.js'
import { authConfigTools } from './auth-config.js'
import { hostingTools } from './hosting.js'
import { domainTools } from './domains.js'
import { queueTools } from './queue.js'
import { workspaceTools } from './workspace.js'
import { aiTools } from './ai.js'
import { storageTools } from './storage.js'
import { realtimeTools } from './realtime.js'
import { ragTools } from './rag.js'
import { notificationTools } from './notifications.js'
import { connectorTools } from './connectors.js'
import { webTools } from './web.js'
import { phoneTools } from './phone.js'
import { versionTools } from './versions.js'
import { deployTools } from './deploy.js'
import { accountTools } from './account.js'
import { supportTools } from './support.js'
import { apiKeyTools } from './api-keys.js'
import { planTools } from './plan.js'
import { ownedDomainTools } from './owned-domains.js'
import { peopleTools } from './people.js'
import { projectDataTools } from './project-data.js'
import { connectionTools } from './connections.js'
import { shipTools } from './ship.js'
import { aiGatewayTools } from './ai-gateway.js'
import { aiWorkspaceTools } from './ai-workspace.js'

export const allTools = {
  ...guideTools,
  ...projectTools,
  ...envTools,
  ...backendTools,
  ...databaseTools,
  ...dataSpaceTools,
  ...authConfigTools,
  ...hostingTools,
  ...domainTools,
  ...queueTools,
  ...workspaceTools,
  ...aiTools,
  ...storageTools,
  ...realtimeTools,
  ...ragTools,
  ...notificationTools,
  ...connectorTools,
  ...webTools,
  ...phoneTools,
  ...versionTools,
  ...deployTools,
  ...accountTools,
  ...supportTools,
  ...apiKeyTools,
  ...planTools,
  ...ownedDomainTools,
  ...peopleTools,
  ...projectDataTools,
  ...connectionTools,
  ...shipTools,
  ...aiGatewayTools,
  ...aiWorkspaceTools,
}
