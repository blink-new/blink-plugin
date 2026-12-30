import { afterAll, beforeEach, describe, expect, it } from 'bun:test'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { askRootsWith, fileToSend, fileToWrite } from './project-folder'

const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'blink-mcp-files-')))
const project = path.join(root, 'shop')
const saved = process.env.BLINK_PROJECT_DIR
const put = (file: string) => { mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); writeFileSync(path.join(root, file), 'x') }
beforeEach(() => {
  delete process.env.BLINK_PROJECT_DIR
  rmSync(project, { recursive: true, force: true })
  for (const file of ['shop/img/logo.png', 'shop/.env', 'shop/.env.local', 'shop/.npmrc', 'shop/.git/config', 'shop/.well-known/a.json', 'shop-secrets/a.txt', 'keys/id_rsa']) put(file)
  askRootsWith(async () => [pathToFileURL(project).href])
})
afterAll(() => { rmSync(root, { recursive: true, force: true }); askRootsWith(async () => []); if (saved !== undefined) process.env.BLINK_PROJECT_DIR = saved })

describe('a file a tool sends', () => {
  it('is one of the project, by a path from it or a full one', async () => {
    for (const asked of ['img/logo.png', './img/../img/logo.png', path.join(project, 'img/logo.png')]) expect(await fileToSend(asked)).toBe(path.join(project, 'img/logo.png'))
    expect(await fileToSend('.well-known/a.json')).toContain('a.json')
  })
  it.each(['../keys/id_rsa', path.join(root, 'keys/id_rsa'), '../shop-secrets/a.txt', '/etc/hosts'])('is never %s', async (asked) => expect(fileToSend(asked)).rejects.toMatchObject({ code: 'OUTSIDE_PROJECT' }))
  it('is not one a link leads to outside', async () => {
    symlinkSync(path.join(root, 'keys/id_rsa'), path.join(project, 'img/a.png'))
    symlinkSync(path.join(root, 'keys'), path.join(project, 'more'))
    for (const asked of ['img/a.png', 'more/id_rsa']) await expect(fileToSend(asked)).rejects.toMatchObject({ code: 'OUTSIDE_PROJECT' })
  })
  it('is no hidden one, and a .env file only where secrets go', async () => {
    symlinkSync('../.env', path.join(project, 'img/config.txt'))
    for (const asked of ['.env', '.npmrc', '.git/config', 'img/config.txt']) await expect(fileToSend(asked)).rejects.toMatchObject({ code: 'HIDDEN_FILE' })
    expect(await fileToSend('.env.local', { secret: true })).toBe(path.join(project, '.env.local'))
    await expect(fileToSend('.npmrc', { secret: true })).rejects.toMatchObject({ code: 'HIDDEN_FILE' })
  })
  it('has to be there, and a file', async () => { for (const asked of ['nope.png', 'img']) await expect(fileToSend(asked)).rejects.toMatchObject({ code: 'FILE_NOT_FOUND' }) })
})

describe('a file a tool writes', () => {
  it('is in the project, also in a folder that is not there yet', async () => {
    expect(await fileToWrite('out.csv')).toBe(path.join(project, 'out.csv'))
    expect(await fileToWrite('new/deep/out.csv')).toBe(path.join(project, 'new/deep/out.csv'))
  })
  it.each(['../out.csv', path.join(homedir(), '.zshrc'), path.join(homedir(), 'out.csv'), '/tmp/out.csv', '.'])('is never %s', async (asked) => expect(fileToWrite(asked)).rejects.toMatchObject({ code: 'OUTSIDE_PROJECT' }))
  it('is a new one, unless the user agreed to lose the one that is there', async () => {
    await expect(fileToWrite('img/logo.png')).rejects.toMatchObject({ code: 'FILE_EXISTS' })
    expect(await fileToWrite('img/logo.png', { replace: true })).toBe(path.join(project, 'img/logo.png'))
  })
  it('is not behind a link', async () => {
    symlinkSync(path.join(root, 'keys'), path.join(project, 'more'))
    symlinkSync(path.join(root, 'keys/id_rsa'), path.join(project, 'out.csv'))
    for (const asked of ['more/new.txt', 'out.csv']) await expect(fileToWrite(asked)).rejects.toMatchObject({ code: 'OUTSIDE_PROJECT' })
  })
  it('is no hidden one, and a .env file only for variables', async () => {
    for (const asked of ['.git/hooks/pre-commit', '.vscode/tasks.json', '.claude/settings.json', '.env.local', 'node_modules/a/index.js']) await expect(fileToWrite(asked)).rejects.toMatchObject({ code: 'HIDDEN_FILE' })
    expect(await fileToWrite('.env.local', { env: true, replace: true })).toBe(path.join(project, '.env.local'))
    await expect(fileToWrite('.vscode/.env', { env: true })).rejects.toMatchObject({ code: 'HIDDEN_FILE' })
  })
})
