import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import express, { type Request, type RequestHandler, type Response } from 'express';
import { errorBody } from '../middleware/errors.js';
import { mcpLimiter } from '../middleware/rateLimit.js';
import { requireMcpKey } from '../middleware/requireMcpKey.js';
import { createLibraryServer } from './server.js';

/**
 * Answers one MCP request. Stateless: a serverless instance cannot count on seeing the next
 * request of a conversation, so each one gets a server and a transport of its own.
 */
async function handle(req: Request, res: Response): Promise<void> {
  const server = createLibraryServer();
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  res.on('close', () => {
    void transport.close();
    void server.close();
  });

  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
}

/** Without sessions there is no stream to open with GET and nothing to end with DELETE. */
function methodNotAllowed(_req: Request, res: Response): void {
  res.status(405).set('Allow', 'POST').json(errorBody('method_not_allowed', 'Use POST.'));
}

const gate: RequestHandler[] = [requireMcpKey, mcpLimiter];

export const mcpRoute = {
  // Larger than the API's 100 KB: a 20,000 character review can take 120 KB as escaped JSON.
  post: [...gate, express.json({ limit: '200kb' }), handle],
  unsupported: [...gate, methodNotAllowed],
} satisfies Record<string, RequestHandler[]>;
