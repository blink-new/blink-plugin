import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'

import { instructions } from './lib/guides.js'
import { serveGuides } from './lib/skills-extension.js'
import { needsPersonResult } from './lib/person.js'
import { allTools } from './tools/index.js'

const server = new McpServer({
  name: 'blink',
  version: '1.8.5',
}, { instructions: instructions() })

for (const [name, tool] of Object.entries(allTools)) {
  const shape = 'shape' in tool.inputSchema ? (tool.inputSchema as any).shape : tool.inputSchema
  server.tool(name, tool.description, shape, async (input: unknown) => {
    try {
      const result = await tool.execute(input as any)
      return { content: [{ type: 'text' as const, text: typeof result === 'string' ? result : JSON.stringify(result, null, 2) }] }
    } catch (err: any) {
      // Not a failure: the agent shows the user the link and goes on when they are done.
      const asked = needsPersonResult(err)
      if (asked) return { content: [{ type: 'text' as const, text: JSON.stringify(asked, null, 2) }] }
      return { content: [{ type: 'text' as const, text: `Error: ${err.message}` }], isError: true }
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
