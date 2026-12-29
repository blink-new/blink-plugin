import { afterAll, beforeEach, describe, expect, it, mock } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import * as os from 'node:os'
import path from 'node:path'

const home = mkdtempSync(path.join(os.tmpdir(), 'blink-mcp-'))
mock.module('node:os', () => ({ ...os, homedir: () => home }))
const { appRequest } = await import('./api')
const { storedLogin } = await import('./login')

const config = path.join(home, '.config', 'blink', 'config.toml')
const realFetch = globalThis.fetch
const realKey = process.env.BLINK_API_KEY
const auths: Array<string | null> = []
const save = (text: string) => { mkdirSync(path.dirname(config), { recursive: true }); writeFileSync(config, text) }

beforeEach(() => {
  auths.length = 0
  rmSync(path.join(home, '.config'), { recursive: true, force: true })
  delete process.env.BLINK_API_KEY
  globalThis.fetch = (async (_url: string, init: RequestInit) => { auths.push(new Headers(init.headers).get('authorization')); return Response.json({}) }) as unknown as typeof fetch
})
afterAll(() => {
  globalThis.fetch = realFetch
  if (realKey !== undefined) process.env.BLINK_API_KEY = realKey
  rmSync(home, { recursive: true, force: true })
})

describe('which key is used', () => {
  const ask = () => appRequest('/api/workspaces')

  it('is BLINK_API_KEY first, then what `blink login` saved', async () => {
    save('[default]\napi_key = "blnk_ak_saved"\nworkspace_id = "wsp_1"\n')
    await ask()
    process.env.BLINK_API_KEY = 'blnk_ak_env'
    await ask()
    expect(auths).toEqual(['Bearer blnk_ak_saved', 'Bearer blnk_ak_env'])
  })

  it('picks up a login made while the server runs', async () => {
    await expect(ask()).rejects.toThrow('cli@latest login')
    save('[default]\napi_key = "blnk_ak_new"\n')
    await ask()
    expect(auths).toEqual(['Bearer blnk_ak_new'])
  })

  // Claude Code passes the text ${BLINK_API_KEY} on as it is when the variable is not set.
  it('takes an empty value or an unfilled ${BLINK_API_KEY} for no key', async () => {
    save('[default]\napi_key = "blnk_ak_saved"\n')
    for (const unset of ['', '  ', '${BLINK_API_KEY}']) { process.env.BLINK_API_KEY = unset; await ask() }
    expect(new Set(auths)).toEqual(new Set(['Bearer blnk_ak_saved']))
  })

  it('without one, says both ways to fix it and sends nothing', async () => {
    const message = await ask().then(() => '', (e: Error) => e.message)
    expect(message).toContain('npx @blinkdotnew/cli@latest login')
    expect(message).toContain('BLINK_API_KEY')
    expect(message).toContain('https://blink.new/settings?tab=api-keys')
    expect(auths).toEqual([])
  })
})

describe('storedLogin', () => {
  it('reads only the default profile, and only a workspace key', () => {
    save('# note\n[work]\napi_key = "blnk_ak_work"\n\n[default]\nworkspace_id = "w"\n')
    expect(storedLogin()).toBeUndefined()
    save('[default]\napi_key = "something else"\n')
    expect(storedLogin()).toBeUndefined()
    save('api_key = "blnk_ak_top"\n')
    expect(storedLogin()).toBe('blnk_ak_top')
  })
})
