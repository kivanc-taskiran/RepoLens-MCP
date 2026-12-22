import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createRepoLensMcpServer } from './server.js';

export async function startMcpServer(): Promise<void> {
  const server = createRepoLensMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

export { createRepoLensMcpServer, SERVER_NAME, SERVER_VERSION } from './server.js';
