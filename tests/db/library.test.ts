/**
 * What only a real database can show. Run with `npm run test:db`, which starts a disposable
 * local Supabase. The address and the signing secret below are the CLI's published defaults.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SignJWT } from 'jose';
import nock from 'nock';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { exportLibrary } from '../../src/library/export.js';
import { book, game, onBook, onGames, onMovie, onSeries } from '../library/catalogues.js';
import type { Database } from '../library/fakeDatabase.js';
import { libraryScenarios } from '../library/libraryScenarios.js';
import { connect, listen, newKey } from '../library/mcpClient.js';

const URL_BASE = 'http://127.0.0.1:56321';
const SECRET = new TextEncoder().encode('super-secret-jwt-token-with-at-least-32-characters-long');

const signFor = (role: string): Promise<string> =>
  new SignJWT({ role })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(SECRET);

let serviceKey: string;

function rest(key: string, query: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${URL_BASE}/rest/v1/library_items${query}`, {
    ...init,
    headers: {
      apikey: key,
      authorization: `Bearer ${key}`,
      'content-type': 'application/json',
      ...init.headers,
    },
  });
}

const insert = (key: string, body: unknown): Promise<Response> =>
  rest(key, '', { method: 'POST', body: JSON.stringify(body) });

const database: Database = {
  seed: async (...rows) => {
    // One at a time: a batch must give every row the same columns.
    for (const row of rows) {
      const response = await insert(serviceKey, row);
      if (!response.ok) throw new Error(await response.text());
    }
  },
  rows: async () =>
    (await (await rest(serviceKey, '?order=id')).json()) as Record<string, unknown>[],
  clear: async () => {
    await rest(serviceKey, '?id=not.is.null', { method: 'DELETE' });
  },
};

const row = { media_type: 'movie', external_id: '550', title: 'Film 550', details: {} };

beforeAll(async () => {
  serviceKey = await signFor('service_role');
  nock.disableNetConnect();
  nock.enableNetConnect('127.0.0.1');
});
beforeEach(async () => {
  vi.stubEnv('SUPABASE_URL', URL_BASE);
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', serviceKey);
  await database.clear();
});
afterEach(() => {
  nock.cleanAll();
  vi.unstubAllEnvs();
});
afterAll(() => nock.enableNetConnect());

describe('library_items', () => {
  it.each(['anon', 'authenticated'])('is closed to %s', async (role) => {
    await database.seed(row);
    const key = await signFor(role);
    const attempts = [
      await rest(key, '?select=id'),
      await insert(key, { ...row, external_id: '1' }),
      await rest(key, '?external_id=eq.550', { method: 'PATCH', body: '{"user_rating":1}' }),
      await rest(key, '?external_id=eq.550', { method: 'DELETE' }),
    ];
    for (const response of attempts) {
      expect(response.status).toBeGreaterThanOrEqual(401);
      expect(await response.json()).toMatchObject({ code: '42501' });
    }
    expect(await database.rows()).toMatchObject([{ user_rating: null }]);
  });

  it.each([
    { user_rating: 0.5 },
    { user_rating: 10.1 },
    { media_type: 'podcast' },
    { catalogue_score: 87 },
    { user_note: '' },
    { title: '' },
  ])('rejects %o by itself', async (fields) => {
    expect((await insert(serviceKey, { ...row, ...fields })).status).toBe(400);
  });

  it('moves updated_at on every change but not on insert', async () => {
    const updated_at = '2020-01-01T00:00:00+00:00';
    await database.seed({ ...row, updated_at });
    expect(await database.rows()).toMatchObject([{ updated_at }]);
    await rest(serviceKey, '?external_id=eq.550', { method: 'PATCH', body: '{"user_rating":1}' });
    expect((await database.rows())[0]?.['updated_at']).not.toBe(updated_at);
  });
});

describe('library on a real database', () => {
  libraryScenarios(() => database);
});

describe('one title of each type', () => {
  it('goes through Claude’s tools, an export and a restore unchanged', async () => {
    const { key, hash } = newKey();
    vi.stubEnv('MCP_API_KEY_SHA256', hash);
    for (const name of ['TMDB_API_KEY', 'GOOGLE_BOOKS_API_KEY', 'IGDB_CLIENT_ID']) {
      vi.stubEnv(name, 'stand-in');
    }
    vi.stubEnv('IGDB_CLIENT_SECRET', 'stand-in');
    onMovie(550);
    onSeries(1396);
    onBook();
    onGames([game]);
    nock('https://www.googleapis.com')
      .get('/books/v1/volumes')
      .query(true)
      .reply(200, { totalItems: 1, items: [book] });

    const app = await listen(createApp('*'));
    const library = await connect(app.url, key);
    const folder = mkdtempSync(join(tmpdir(), 'serapeum-db-'));
    try {
      const items = [
        { type: 'movie', id: '550' },
        { type: 'tv', id: '1396' },
        { type: 'book', id: 'aB_-9' },
        { type: 'game', id: '550' },
      ];
      const review = 'Two "paragraphs",\n\nwith ñ, \\n, a tab\t and 🎬.';
      for (const item of items) {
        expect((await library.call('save_item', item)).value.created).toBe(true);
        expect((await library.call('update_item', { ...item, rating: 8.5 })).isError).toBe(false);
        expect((await library.call('save_review', { ...item, text: review })).isError).toBe(false);
      }
      const search = await library.call('search_catalog', { category: 'books', query: 'book' });
      expect(search.value.results).toMatchObject([{ id: 'aB_-9', saved: true }]);
      expect((await library.call('list_library', { rated: true })).value.total).toBe(4);

      const first = await exportLibrary(join(folder, 'first.json'), process.cwd());
      const stored = await database.rows();

      await database.clear();
      const restore = /<!-- restore -->\n```bash\n([\s\S]*?)```/.exec(
        readFileSync('docs/library.md', 'utf-8')
      )?.[1];
      execFileSync('bash', ['-c', restore ?? 'exit 1'], {
        env: {
          PATH: process.env['PATH'],
          EXPORT_FILE: first.path,
          SUPABASE_URL: URL_BASE,
          SUPABASE_SERVICE_ROLE_KEY: serviceKey,
        },
      });
      expect(await database.rows()).toEqual(stored);

      const second = await exportLibrary(join(folder, 'second.json'), process.cwd());
      const itemsOf = (path: string): unknown => JSON.parse(readFileSync(path, 'utf-8')).items;
      expect(itemsOf(second.path)).toEqual(itemsOf(first.path));

      for (const item of items) {
        const removed = await library.call('remove_item', { ...item, confirm: true });
        expect(removed.value.removed).toMatchObject({ ...item, rating: 8.5, review });
      }
      expect(await database.rows()).toEqual([]);
    } finally {
      rmSync(folder, { recursive: true });
      await library.client.close();
      await app.close();
    }
  });
});
