import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import { guides, skillEntry } from './guides.js'

/** For how long a client may keep the list: the guides change only with a new version of this server. */
const CACHE = { ttlMs: 3_600_000, cacheScope: 'public' }

/**
 * Every guide as a resource, and the MCP skills extension on top (SEP-2640, `io.modelcontextprotocol/skills`): a client that
 * knows it lists and loads the guides as skills by itself. The SDK has no helper for it yet, so its two methods stand here.
 */
export function serveGuides(server: McpServer) {
  for (const guide of guides()) {
    guide.files.forEach((file, i) => server.registerResource(i ? `${guide.name}/${file.uri.split('/').pop()}` : guide.name, file.uri,
      { mimeType: 'text/markdown', ...(!i && { description: guide.frontmatter.description }) },
      async () => ({ contents: [{ uri: file.uri, mimeType: 'text/markdown', text: file.text }] })))
  }
  server.server.registerCapabilities({ extensions: { 'io.modelcontextprotocol/skills': {} } })
  server.server.setRequestHandler(z.object({ method: z.literal('skills/list'), params: z.object({ cursor: z.string().optional() }).passthrough().optional() }),
    () => ({ resultType: 'complete', skills: guides().map(skillEntry), ...CACHE }))
  server.server.setRequestHandler(z.object({ method: z.literal('skills/get'), params: z.object({ uri: z.string() }).passthrough() }), ({ params }) => {
    const guide = guides().find((g) => g.files[0].uri === params.uri)
    if (!guide) throw new McpError(ErrorCode.InvalidParams, `No skill at ${params.uri}`)
    return { resultType: 'complete', skill: skillEntry(guide) }
  })
}
