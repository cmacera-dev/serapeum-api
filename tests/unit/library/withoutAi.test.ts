import { expect, it, vi } from 'vitest';

// Unlike the rest of the suite, this fails if anything the library imports reaches the AI module.
vi.mock('../../../src/lib/ai.js', () => {
  throw new Error('The library must not load the AI configuration');
});

it('loads the catalogues, the library and its MCP server without the AI configuration', async () => {
  for (const name of ['AI_PROVIDER', 'GEMINI_MODEL', 'OLLAMA_MODEL']) vi.stubEnv(name, undefined);
  await expect(import('../../../src/mcp/server.js')).resolves.toBeDefined();
  await expect(import('../../../src/library/imdb-import.js')).resolves.toBeDefined();
  await expect(import('../../../src/library/export.js')).resolves.toBeDefined();
  vi.unstubAllEnvs();
});
