import { z } from 'zod'
import { appAnswer, appRequest, projectCredentialHeader, projectResourcesRequest, ToolRefusal } from '../lib/api.js'
import { downloadInto } from '../lib/database-files.js'
import { fileToWrite } from '../lib/project-folder.js'
import { at } from '../shared/api-path.js'
import { ExportFolderError, exportProject, PARTS, type Blink, type PartName } from '../lib/project-export.js'

/** A client gives up on a call after a minute or so, and a project can take an hour. The work goes on here meanwhile. */
const SECONDS = 45, TRIES = 5

const reach = (projectId: string): Blink => ({
  json: (path, body) => appRequest(path, body && { body }),
  answer: (path) => appAnswer(path),
  storage: (what) => projectResourcesRequest(projectId, (id) => at`/api/storage/${id}/` + what),
  headersFor: (url) => projectCredentialHeader(projectId, url),
  database: async (link, part, bytes) => {
    for (let tries = 0; tries < TRIES; tries++) if (await downloadInto(await link(), part, bytes, 600)) return
    throw new Error('The download of the database stopped several times')
  },
})

type Done = Awaited<ReturnType<typeof exportProject>>
const running = new Map<string, { projectId: string; now?: PartName; work: Promise<Done> }>()

function begin(projectId: string, out: string, without?: PartName[]) {
  const job: { projectId: string; now?: PartName; work: Promise<Done> } = { projectId, work: undefined as never }
  job.work = exportProject(reach(projectId), { projectId, out, without, tell: (part) => { job.now = part } })
  // Nobody may be waiting when it ends. The next call hears it.
  job.work.catch(() => undefined)
  running.set(out, job)
  return job
}

async function save({ projectId, saveTo, without }: { projectId: string; saveTo: string; without?: PartName[] }): Promise<unknown> {
  // The engine itself refuses a folder with something else in it, and any name that would leave the folder.
  const out = await fileToWrite(saveTo, { replace: true }), job = running.get(out) ?? begin(projectId, out, without)
  if (job.projectId !== projectId) throw new ToolRefusal('FOLDER_IN_USE', `${out} is getting an export of ${job.projectId} just now.`, 'Choose another folder.')
  let timer: NodeJS.Timeout | undefined
  const waited = new Promise<null>((done) => { timer = setTimeout(() => done(null), SECONDS * 1000) })
  try {
    const done = await Promise.race([job.work, waited])
    if (!done) return { status: 'running', folder: out, now: job.now, next: 'It goes on by itself. Call this tool again with the same input to wait for it.' }
    running.delete(out)
    return { status: done.status, folder: out, parts: done.parts, ...(done.status === 'incomplete' ? { next: 'Call the tool again with the same input: it goes on with what is missing.' } : { note: 'It holds the data of the app’s users and their password hashes. Keep it as safe as the database, and out of git.' }) }
  } catch (error) {
    running.delete(out)
    throw error instanceof ExportFolderError ? new ToolRefusal('FOLDER_TAKEN', error.message, error.hint) : error
  } finally { clearTimeout(timer) }
}

export const projectExportTools = {
  blink_project_export: {
    description: 'Download a whole project into one folder in the project: the database as a SQLite file, every stored file, the people who sign in, settings with the names of the environment variables, the live website, the backend’s source, and the code of a project made in the app builder. No key and no value of a variable is in it. Large projects take several calls; the same input goes on.',
    inputSchema: z.strictObject({
      projectId: z.string(),
      saveTo: z.string().describe('Path in the project of a new or empty folder, or of one this tool began'),
      without: z.array(z.enum(PARTS)).optional().describe('Parts to leave out'),
    }),
    execute: save,
  },
}
