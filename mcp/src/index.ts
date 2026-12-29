import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'

import { allTools } from './tools/index.js'

const server = new McpServer({
  name: 'blink',
  version: '1.8.0',
})

for (const [name, tool] of Object.entries(allTools)) {
  const shape = 'shape' in tool.inputSchema ? (tool.inputSchema as any).shape : tool.inputSchema
  server.tool(name, tool.description, shape, async (input: unknown) => {
    try {
      const result = await tool.execute(input as any)
      return { content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }] }
    } catch (err: any) {
      return { content: [{ type: 'text' as const, text: `Error: ${err.message}` }], isError: true }
    }
  })
}

async function main() {
  const transport = new StdioServerTransport()
  await server.connect(transport)
}

main().catch((err) => {
  process.stderr.write(`Fatal: ${err.message}\n`)
  process.exit(1)
})
