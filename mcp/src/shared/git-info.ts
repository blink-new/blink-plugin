import { execFile } from 'node:child_process'

/** Blink stores up to 200 characters of a deploy's name. */
const MAX_NAME = 200
const LOCAL_CHANGES = ' and local changes'
const TIMEOUT_MS = 1500

export interface GitDeployInfo {
  /** The latest commit's subject, plus " and local changes" when tracked files are modified. */
  name: string
  /** `branch` is left out on a detached HEAD, as in most CI checkouts. */
  git: { commit: string; branch?: string }
}

/** Git's output, or undefined on any failure: no git, no repo, no commit yet, or too slow. */
function git(dir: string, args: string[]): Promise<string | undefined> {
  return new Promise((resolve) => {
    // GIT_OPTIONAL_LOCKS=0: `status` must not take the index lock from a git command the person is running.
    const env = { ...process.env, GIT_OPTIONAL_LOCKS: '0' }
    try {
      execFile('git', ['-C', dir, ...args], { timeout: TIMEOUT_MS, env, windowsHide: true }, (err, stdout) => resolve(err ? undefined : stdout.trim()))
    } catch {
      resolve(undefined)
    }
  })
}

/** What a deploy of `dir` ships. Undefined outside a git repo; git never fails a deploy. */
export async function gitDeployInfo(dir: string): Promise<GitDeployInfo | undefined> {
  const [head, branch, changes] = await Promise.all([
    git(dir, ['log', '-1', '--format=%H%n%s']),
    git(dir, ['symbolic-ref', '--short', '-q', 'HEAD']),
    git(dir, ['status', '--porcelain', '--untracked-files=no']),
  ])
  if (!head) return undefined
  const [commit, subject = ''] = head.split('\n')
  const suffix = changes ? LOCAL_CHANGES : ''
  return { name: subject.slice(0, MAX_NAME - suffix.length) + suffix, git: { commit, branch: branch || undefined } }
}
