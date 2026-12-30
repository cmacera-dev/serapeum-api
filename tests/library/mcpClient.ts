import { createHash, randomBytes } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Express } from 'express';

export function newKey(): { key: string; hash: string } {
  const key = randomBytes(32).toString('hex');
  return { key, hash: createHash('sha256').update(key).digest('hex') };
}

export async function listen(app: Express): Promise<{ url: string; close: () => Promise<void> }> {
  const server = await new Promise<Server>((resolve) => {
    const started = app.listen(0, '127.0.0.1', () => resolve(started));
  });
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

export interface LibraryClient {
  client: Client;
  /** Calls a tool and returns its text, parsed when it is JSON. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- tests assert on its shape
  call: (name: string, args: Record<string, unknown>) => Promise<{ value: any; isError: boolean }>;
}

export async function connect(url: string, key: string): Promise<LibraryClient> {
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${url}/mcp`), {
      requestInit: { headers: { 'x-api-key': key } },
    })
  );
  return {
    client,
    call: async (name, args) => {
      const result = await client.callTool({ name, arguments: args });
      const [first] = result.content as { text: string }[];
      const text = first?.text ?? '';
      const isError = result.isError === true;
      return { value: isError ? text : JSON.parse(text), isError };
    },
  };
}
