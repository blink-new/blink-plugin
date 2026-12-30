// What watches and changes a deployed project, in files of their own.
import { backendVersionTools } from './backend-versions.js'
import { dnsSetupTools } from './dns-setup.js'
import { emailLookTools } from './email-look.js'
import { emailTools } from './email.js'
import { watchTools } from './watch.js'

export const shipTools = { ...watchTools, ...backendVersionTools, ...emailTools, ...emailLookTools, ...dnsSetupTools }
