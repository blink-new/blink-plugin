import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import type { z } from 'zod'

import { answer, failure } from './lib/answer.js'
import { instructions } from './lib/guides.js'
import { serveGuides } from './lib/skills-extension.js'
import { refuseUnknownFields } from './lib/unknown-fields.js'
import { askRootsWith } from './lib/project-folder.js'
import { allTools } from './tools/index.js'

const server = new McpServer({
  name: 'blink',
  version: '1.13.1',
}, { instructions: instructions() })

// A client that opened a project says which folder it is; one that can't leaves it to where this server was started.
askRootsWith(async () => {
  if (!server.server.getClientCapabilities()?.roots) return []
  return (await server.server.listRoots(undefined, { timeout: 5000 })).roots.map((root) => root.uri)
})

for (const [name, tool] of Object.entries(allTools)) {
  refuseUnknownFields(tool.inputSchema as z.ZodType)
  // The schema whole, not its shape: from a shape the SDK makes one that drops what it doesn't know.
  server.registerTool(name, { description: tool.description, inputSchema: tool.inputSchema as z.ZodType }, async (input: unknown) => {
    try {
      return answer(await tool.execute(input as any))
    } catch (error) {
      return failure(error)
    }
  })
}

serveGuides(server)

async function main() {
  const transport = new StdioServerTransport()
  await server.connect(transport)
}

main().catch((err) => {
  process.stderr.write(`Fatal: ${err.message}\n`)
  process.exit(1)
})
