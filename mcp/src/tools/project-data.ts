import { databaseCopyTools } from './database-copies.js'
import { databaseStagingTools } from './database-staging.js'

/** Storage, database, staging, project keys, environment: what has a file of its own. */
export const projectDataTools = { ...databaseCopyTools, ...databaseStagingTools }
