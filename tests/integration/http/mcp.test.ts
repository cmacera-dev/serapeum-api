import {
  BasicTracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace-node';
import { trace } from '@opentelemetry/api';
import type { Express } from 'express';
import nock from 'nock';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { onGames, onMovie, SECRETS, stubCatalogueKeys, TMDB } from '../../library/catalogues.js';
import { startFakeDatabase, type FakeDatabase } from '../../library/fakeDatabase.js';
import { connect, listen, newKey, type LibraryClient } from '../../library/mcpClient.js';

const { key, hash } = newKey();
const film = { type: 'movie', id: '550' };
const row = { media_type: 'movie', external_id: '550', title: 'Film 550' };

let database: FakeDatabase;
let open: { url: string; close: () => Promise<void> }[] = [];

/** Starts the app with counters of its own: the limits are read when the module loads. */
async function start(env: Record<string, string> = {}): Promise<string> {
  vi.resetModules();
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
  const { createApp } = await import('../../../src/app.js');
  const running = await listen(createApp('*') as Express);
  open.push(running);
  return running.url;
}

function request(url: string, headers: Record<string, string> = {}, method = 'POST') {
  return fetch(url, {
    method,
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...headers,
    },
    ...(method === 'POST'
      ? { body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) }
      : {}),
  });
}

beforeAll(async () => {
  database = await startFakeDatabase();
  nock.disableNetConnect();
  nock.enableNetConnect('127.0.0.1');
});
afterAll(async () => {
  await database.close();
  nock.enableNetConnect();
});
beforeEach(async () => {
  await database.clear();
  stubCatalogueKeys();
  vi.stubEnv('SUPABASE_URL', database.url);
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'database-secret-value');
  vi.stubEnv('MCP_API_KEY_SHA256', hash);
});
afterEach(async () => {
  await Promise.all(open.map(({ close }) => close()));
  open = [];
  nock.cleanAll();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('access to /mcp', () => {
  it('answers 401 without the key, whatever else is sent', async () => {
    const url = await start();
    const attempts = [
      request(`${url}/mcp`),
      request(`${url}/mcp`, { 'x-api-key': 'wrong' }),
      request(`${url}/mcp`, { 'x-api-key': hash }),
      request(`${url}/mcp?x-api-key=${key}`),
      request(`${url}/mcp`, { authorization: `Bearer ${key}` }),
      request(`${url}/mcp`, {}, 'GET'),
    ];
    for (const response of await Promise.all(attempts)) {
      expect(response.status).toBe(401);
      expect(await response.json()).toMatchObject({ error: 'unauthorized' });
    }
  });

  it('answers with the key, and 405 to methods it has no use for', async () => {
    const url = await start();
    expect((await request(`${url}/mcp`, { 'x-api-key': key })).status).toBe(200);
    for (const method of ['GET', 'DELETE']) {
      const response = await request(`${url}/mcp`, { 'x-api-key': key }, method);
      expect(response.status).toBe(405);
      expect(response.headers.get('allow')).toBe('POST');
    }
  });

  it.each(['', 'not-a-hash', hash.slice(1)])('is closed with "%s" as its hash', async (value) => {
    nock(database.url).get('/rest/v1/query_cache').query(true).reply(200, []);
    const url = await start({ MCP_API_KEY_SHA256: value });
    expect((await request(`${url}/mcp`, { 'x-api-key': key })).status).toBe(503);
    expect((await fetch(`${url}/health`)).status).toBe(200);
  });

  it('counts rejected attempts apart from the owner’s requests', async () => {
    const url = await start({
      RATE_LIMIT_MCP_REJECTED_MAX: '2',
      RATE_LIMIT_MCP_MAX: '3',
      RATE_LIMIT_BACKSTOP_MAX: '1',
    });
    const attempt = async (value: string): Promise<number> =>
      (await request(`${url}/mcp`, { 'x-api-key': value })).status;
    expect([await attempt('a'), await attempt('b'), await attempt('c')]).toEqual([401, 401, 429]);
    expect([await attempt(key), await attempt(key), await attempt(key)]).toEqual([200, 200, 200]);
    expect(await attempt(key)).toBe(429);
  });

  it('takes a review of the longest length even when its client escapes it', async () => {
    await database.seed(row);
    const url = await start();
    const call = {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'save_review', arguments: { ...film, text: 'ñ'.repeat(20_000) } },
    };
    const response = await fetch(`${url}/mcp`, {
      method: 'POST',
      headers: {
        'x-api-key': key,
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify(call).replaceAll('ñ', '\\u00f1'),
    });
    expect(response.status).toBe(200);
    expect((await database.rows())[0]?.['user_note']).toHaveLength(20_000);
  });
});

describe('library tools', () => {
  let library: LibraryClient;
  beforeEach(async () => {
    library = await connect(await start(), key);
  });
  afterEach(() => library.client.close());

  it('lists the seven, declaring what each may do', async () => {
    const { tools } = await library.client.listTools();
    const effects = tools.map(({ name, annotations }) => [
      name,
      annotations?.readOnlyHint,
      annotations?.destructiveHint,
    ]);
    expect(effects).toEqual([
      ['search_catalog', true, false],
      ['list_library', true, false],
      ['get_item', true, false],
      ['save_item', false, false],
      ['update_item', false, true],
      ['save_review', false, true],
      ['remove_item', false, true],
    ]);
    for (const { description, inputSchema } of tools) {
      expect(description).toBeTruthy();
      expect(Object.keys(inputSchema.properties ?? {})).not.toHaveLength(0);
    }
  });

  it('takes a film from search to removal', async () => {
    nock(TMDB)
      .get('/3/search/multi')
      .query(true)
      .reply(200, {
        results: [
          {
            id: 550,
            media_type: 'movie',
            title: 'Film 550',
            poster_path: '/p.jpg',
            overview: 'O',
            vote_count: 1,
          },
        ],
        total_pages: 1,
        total_results: 1,
      });
    onMovie(550);

    const search = await library.call('search_catalog', { category: 'media', query: 'film' });
    expect(search.value.results[0]).toMatchObject({ ...film, saved: false });

    const saved = await library.call('save_item', film);
    expect(saved.value).toMatchObject({ created: true, item: { consumed: false } });
    expect(saved.value.item).not.toHaveProperty('details');

    const rated = await library.call('update_item', { ...film, rating: 8.5 });
    expect(rated.value).toMatchObject({ rating: 8.5, consumed: true });

    await library.call('save_review', { ...film, text: 'First.' });
    const refused = await library.call('save_review', { ...film, text: 'Second.' });
    expect(refused.isError).toBe(true);
    expect(refused.value).toContain('First.');

    const read = await library.call('get_item', film);
    expect(read.value).toMatchObject({ review: 'First.', details: { id: 550 } });
    expect((await library.call('list_library', { rated: true })).value.total).toBe(1);

    const unconfirmed = await library.call('remove_item', film);
    expect(unconfirmed.isError).toBe(true);
    expect(unconfirmed.value).toMatch(/Film 550.*rating of 8.5.*review.*confirm/s);
    const removed = await library.call('remove_item', { ...film, confirm: true });
    expect(removed.value.removed).toMatchObject({ review: 'First.', rating: 8.5 });
  });

  it('answers a failure without its detail, and logs it without anything private', async () => {
    const spans = new InMemorySpanExporter();
    const provider = new BasicTracerProvider();
    provider.addSpanProcessor(new SimpleSpanProcessor(spans));
    trace.setGlobalTracerProvider(provider);
    // Shows that spans do reach the exporter, so that finding nothing in it means something.
    trace.getTracer('test').startSpan('control').end();
    const lines: string[] = [];
    for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, method).mockImplementation((...args) => void lines.push(args.join(' ')));
    }

    nock(TMDB).get('/3/movie/550').query(true).reply(401, {});
    onGames([], 500);
    nock(TMDB)
      .get('/3/search/multi')
      .query(true)
      .replyWithError(Object.assign(new Error('hang up'), { code: 'EPIPE' }));
    const answers = [
      await library.call('save_item', film),
      await library.call('save_item', { type: 'game', id: '550' }),
      await library.call('search_catalog', { category: 'media', query: 'film' }),
    ];
    database.failWith({
      status: 400,
      body: { code: '23514', message: 'Failing row contains (My private review)' },
    });
    answers.push(await library.call('save_review', { ...film, text: 'My private review' }));

    expect(answers.every(({ isError }) => isError)).toBe(true);
    expect(lines).toHaveLength(4);
    expect(lines[3]).toContain('23514');
    const everything = JSON.stringify([
      answers,
      lines,
      spans.getFinishedSpans().map(({ name, attributes, events }) => [name, attributes, events]),
    ]);
    const secrets = [...Object.values(SECRETS), key, hash, 'database-secret-value', 'igdb-token'];
    for (const secret of [...secrets, 'My private review']) {
      expect(everything).not.toContain(secret);
    }
    expect(answers.map(({ value }) => value).join()).not.toMatch(/23514|status|code=/);
    expect(everything).toContain('control');
    trace.disable();
  });

  it('survives an unexpected fault', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await database.seed(row);
    database.failWith({ status: 200, body: { not: 'a list' } });
    const answer = await library.call('list_library', {});
    expect(answer.isError).toBe(true);
    expect(answer.value).not.toContain('TypeError');
    expect(error).toHaveBeenCalledOnce();
  });
});
