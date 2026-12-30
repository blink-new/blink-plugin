import { databaseCopyTools } from './database-copies.js'
import { databaseStagingTools } from './database-staging.js'
import { databaseTableTools } from './database-tables.js'
import { projectExportTools } from './project-export.js'
import { projectKeyTools } from './project-keys.js'

/** Storage, database, staging, project keys, environment: what has a file of its own. */
export const projectDataTools = { ...databaseCopyTools, ...databaseStagingTools, ...databaseTableTools, ...projectKeyTools, ...projectExportTools }
