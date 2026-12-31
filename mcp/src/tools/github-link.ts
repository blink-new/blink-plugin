import { z } from 'zod'
import { appRequest } from '../lib/api.js'
import { confirmed, confirmInput } from '../lib/confirm.js'
import { at } from '../shared/api-path.js'

const projectId = z.string().describe('Project ID')
const pathTo = (route: 'project' | 'branches' | 'sync', id: string) => at`/api/connect/github/${route}?projectId=${id}`
const APP_BUILDER = 'Only for apps made in the Blink app builder; a site built on this computer uses git as always.'

interface LinkInput { projectId: string; repository?: string; branch?: string; create?: boolean; isPublic?: boolean; replace?: boolean }
interface BranchInput { projectId: string; branch?: string; create?: boolean; from?: string }
interface SyncInput { projectId: string; direction: 'push' | 'pull'; force?: boolean; message?: string; confirm?: boolean }

/** The repository a project of the app builder is mirrored to. */
export const githubLinkTools = {
  blink_github_link: {
    description: `Link a project to a GitHub repository, or without one show the link it has. Every new version is pushed there from then on. When Blink can't reach the repository yet, you get one link for the user. ${APP_BUILDER}`,
    inputSchema: z.strictObject({
      projectId,
      repository: z.string().optional().describe('owner/name'),
      branch: z.string().optional().describe("Default: the repository's own"),
      create: z.boolean().optional().describe("Make the repository when it isn't there"),
      isPublic: z.boolean().optional().describe('With create: a public one. Default: private'),
      replace: z.boolean().optional().describe('The project is linked to another repository: link it to this one instead. Ask the user first'),
    }),
    execute: async ({ projectId: id, repository, branch, create, isPublic, replace }: LinkInput) => repository
      ? appRequest(pathTo('project', id), { body: { repository, ...(branch && { branch }), ...(create && { create: true, private: !isPublic }), ...(replace && { replace: true }) } })
      : appRequest(pathTo('sync', id)),
  },
  blink_github_branch: {
    description: 'List the branches of the linked repository, or switch the project to one. Its files stay as they are until a pull.',
    inputSchema: z.strictObject({
      projectId,
      branch: z.string().optional().describe('Switch to this one. Leave it out to list them'),
      create: z.boolean().optional().describe('Make it first'),
      from: z.string().optional().describe('With create: the branch to start from. Default: the one the project works on'),
    }),
    execute: async ({ projectId: id, branch, create, from }: BranchInput) => branch
      ? appRequest(pathTo('branches', id), { body: { projectId: id, branchName: branch, action: create ? 'create_and_set_target' : 'set_target', ...(from && { fromBranch: from }) } })
      : appRequest(pathTo('branches', id)),
  },
  blink_github_sync: {
    description: "Send the project's files to the linked repository (push), or get the repository's files into the project and save a version (pull). When both sides changed it stops and says so; force overwrites one side and needs confirm. Can take a few minutes.",
    inputSchema: z.strictObject({
      projectId,
      direction: z.enum(['push', 'pull']),
      message: z.string().optional().describe('Commit message for a push'),
      force: z.boolean().optional(),
      ...confirmInput,
    }),
    execute: async ({ projectId: id, direction, force, message, confirm }: SyncInput) => {
      if (force) confirmed(direction === 'push' ? 'This overwrites the files on GitHub that differ from the project.' : "This overwrites the project's files that differ from GitHub.", { confirm })
      return appRequest(pathTo('sync', id), { body: { direction, persistVersion: true, ...(force && { forceOverwrite: true }), ...(message && { commitMessage: message }) } })
    },
  },
  blink_github_auto_push: {
    description: 'Whether every new version of the project is pushed to the linked repository by itself.',
    inputSchema: z.strictObject({ projectId, on: z.boolean() }),
    execute: async ({ projectId: id, on }: { projectId: string; on: boolean }) => appRequest(pathTo('project', id), { method: 'PATCH', body: { auto_sync: on } }),
  },
  blink_github_unlink: {
    description: 'Take the link to the repository away. The repository stays as it is; new versions no longer go there. Needs confirm.',
    inputSchema: z.strictObject({ projectId, ...confirmInput }),
    execute: async ({ projectId: id, confirm }: { projectId: string; confirm?: boolean }) => {
      confirmed('New versions of this project will no longer go to GitHub.', { confirm })
      return appRequest(pathTo('project', id), { method: 'DELETE' })
    },
  },
}
