import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'

import { answer, failure } from './lib/answer.js'
import { instructions } from './lib/guides.js'
import { serveGuides } from './lib/skills-extension.js'
import { allTools } from './tools/index.js'

const server = new McpServer({
  name: 'blink',
  version: '1.9.1',
}, { instructions: instructions() })

for (const [name, tool] of Object.entries(allTools)) {
  const shape = 'shape' in tool.inputSchema ? (tool.inputSchema as any).shape : tool.inputSchema
  server.tool(name, tool.description, shape, async (input: unknown) => {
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
