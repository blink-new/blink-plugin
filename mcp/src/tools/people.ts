import { projectTeamTools } from './project-team.js'
import { userTools } from './users.js'
import { workspacePeopleTools } from './workspace-people.js'

export const peopleTools = { ...userTools, ...projectTeamTools, ...workspacePeopleTools }
