// Every tool the server registers. A tool left out here does not exist for anyone.
import { projectTools } from './project.js'
import { envTools } from './env.js'
import { backendTools } from './backend.js'
import { databaseTools } from './database.js'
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
import { agentTools } from './agents.js'
import { phoneTools } from './phone.js'
import { functionTools } from './functions.js'
import { versionTools } from './versions.js'
import { deployTools } from './deploy.js'

export const allTools = {
  ...projectTools,
  ...envTools,
  ...backendTools,
  ...databaseTools,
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
  ...agentTools,
  ...phoneTools,
  ...functionTools,
  ...versionTools,
  ...deployTools,
}
