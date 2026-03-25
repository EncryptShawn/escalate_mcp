// src/index.ts
// MCP server entrypoint, tool registration, orchestration

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { registerArchitectTool } from './architect/index.js';
import { registerDebuggerTool } from './debugger/index.js';
import { logToStderr } from './shared/index.js';

async function main(): Promise<void> {
  const server = new McpServer({
    name: 'escalate-code-advisor',
    version: '2.0.0'
  });

  // Register both tools
  registerArchitectTool(server);
  registerDebuggerTool(server);

  // Connect to stdio transport
  const transport = new StdioServerTransport();
  await server.connect(transport);
  logToStderr('Escalate Code Advisor MCP server started (architect + debugger)', 'info');
}

// Start the server
main().catch(error => {
  logToStderr(`Fatal error: ${error instanceof Error ? error.message : String(error)}`, 'error');
  process.exit(1);
});