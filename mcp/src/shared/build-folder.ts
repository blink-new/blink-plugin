import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'

export interface BuildFile {
  path: string
  data: Buffer
}

const BUILD_DIRS = ['dist', 'build', 'out']

/** The usual build folders that exist in `base`. */
export const findBuildDirs = (base = '.') => BUILD_DIRS.filter((dir) => statSync(join(base, dir), { throwIfNoEntry: false })?.isDirectory())

/** Part of a site: app links and security.txt (RFC 8615), and the icons and fonts `expo export` copies out of packages. */
const PUBLISHED = ['.well-known', 'assets/node_modules']

/** Never published, whatever folder is named: secrets, git history, installed packages and other dotfiles. */
function isPrivate(path: string, name: string): boolean {
  if (name.startsWith('.env')) return true
  if (PUBLISHED.some((dir) => path === dir || path.startsWith(`${dir}/`))) return false
  return name.startsWith('.') || name === 'node_modules'
}

/** Blink takes 50 MB. Far above that the wrong folder was named, so it is not read into memory first. */
const MOST_READ = 500 * 1024 * 1024

/** `path` is in `folder`, or is it. Both are real paths. */
export const isInside = (folder: string, path: string): boolean => {
  const way = relative(folder, path)
  return way === '' || (way !== '..' && !way.startsWith(`..${sep}`) && resolve(folder, way) === path)
}

/** A link can have a harmless name and lead to a secret, so what it leads to counts too. */
function leadsToSecret(real: string): boolean {
  return real.split(sep).some((part) => part.startsWith('.env') || part === '.git')
}

/**
 * Every file to upload, with forward-slash paths, and what was left out (a skipped folder is one entry). `within` is a
 * folder that no file may come from outside of, also not through a link.
 */
export function collectBuildFiles(dir: string, within?: string): { files: BuildFile[]; skipped: string[] } {
  const files: BuildFile[] = []
  const skipped: string[] = []
  const held = within && realpathSync(within)
  let bytes = 0
  const add = (path: string, isLink: boolean) => {
    const file = join(dir, path)
    const real = isLink || held ? realpathSync(file) : file
    if (held && !isInside(held, real)) throw new Error(`${path} is a link to a file outside the project, so nothing was uploaded. Put the file itself into the folder.`)
    if (isLink && leadsToSecret(real)) return void skipped.push(path)
    bytes += statSync(file).size
    if (bytes > MOST_READ) throw new Error(`${dir} is larger than 500 MB, and Blink accepts up to 50 MB. Name the folder your build made.`)
    files.push({ path, data: readFileSync(file) })
  }
  const walk = (folder: string) => {
    for (const entry of readdirSync(join(dir, folder), { withFileTypes: true })) {
      const path = folder ? `${folder}/${entry.name}` : entry.name
      if (isPrivate(path, entry.name)) skipped.push(path)
      else if (entry.isDirectory()) walk(path)
      else add(path, entry.isSymbolicLink())
    }
  }
  walk('')
  return { files, skipped }
}
