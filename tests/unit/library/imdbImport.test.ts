import { readFileSync } from 'node:fs';
import nock from 'nock';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readImdbExports } from '../../../src/library/imdb-csv.js';
import { importFromImdb, type ImportReport } from '../../../src/library/imdb-import.js';
import { movie, series, stubCatalogueKeys, TMDB } from '../../library/catalogues.js';
import { startFakeDatabase, type FakeDatabase } from '../../library/fakeDatabase.js';

const fixture = (name: string): string =>
  readFileSync(new URL(`../../fixtures/imdb/${name}.csv`, import.meta.url), 'utf-8');
const files = { ratings: fixture('ratings'), watchlist: fixture('watchlist') };

let database: FakeDatabase;

/** Which TMDB titles the invented IMDb ids stand for. tt0000005 stands for none. */
function stubTmdb(): void {
  const find = (imdb: string, body: object): void =>
    void nock(TMDB).persist().get(`/3/find/${imdb}`).query(true).reply(200, body);
  find('tt0000001', { movie_results: [{ id: 1 }], tv_results: [] });
  find('tt0000002', { movie_results: [], tv_results: [{ id: 2 }] });
  find('tt0000005', { movie_results: [], tv_results: [] });
  find('tt0000006', { movie_results: [{ id: 6 }], tv_results: [] });
  for (const id of [1, 6])
    nock(TMDB).persist().get(`/3/movie/${id}`).query(true).reply(200, movie(id));
  nock(TMDB).persist().get('/3/tv/2').query(true).reply(200, series(2));
}

const run = (apply: boolean): Promise<ImportReport> =>
  importFromImdb(readImdbExports(files).entries, { apply, pauseMs: 0 });
const ids = (rows: { imdbId: string }[]): string[] => rows.map(({ imdbId }) => imdbId);
const stored = async (id: string): Promise<Record<string, unknown> | undefined> =>
  (await database.rows()).find((row) => row['external_id'] === id);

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
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'key');
  stubTmdb();
});
afterEach(() => {
  nock.cleanAll();
  vi.unstubAllEnvs();
});

describe('reading IMDb exports', () => {
  it('keeps films and series once, rated when in both files, and reports the rest', () => {
    const { entries, skipped } = readImdbExports(files);
    expect(entries.map(({ imdbId, rating, addedAt }) => [imdbId, rating, addedAt])).toEqual([
      ['tt0000001', 8, '2021-03-04T12:00:00.000Z'],
      ['tt0000002', 7, '2021-03-05T12:00:00.000Z'],
      ['tt0000005', 5, '2021-03-08T12:00:00.000Z'],
      ['tt0000006', null, '2022-02-02T12:00:00.000Z'],
    ]);
    expect(skipped).toEqual([
      { imdbId: 'tt0000003', title: 'Some Game', reason: 'It is a game.' },
      { imdbId: 'tt0000004', title: 'One Episode', reason: 'It is a single episode.' },
    ]);
  });

  it('names the columns that are missing', () => {
    expect(() => readImdbExports({ ratings: 'Const,Title\ntt1,One\n' })).toThrow(
      'Missing columns: Title Type, Your Rating, Date Rated'
    );
    expect(() => readImdbExports({ watchlist: 'a,b\n"unclosed' })).toThrow('not a readable CSV');
  });

  it('reports rows it cannot trust instead of guessing', () => {
    const head = '\uFEFFConst,Your Rating,Date Rated,Title,Title Type\n';
    const { entries, skipped } = readImdbExports({
      ratings: `${head}nm1,8,2021-01-01,A,Movie\ntt1,,2021-01-01,B,Movie\ntt2,8,2021-02-30,C,Movie\ntt3,8,2021-01-01,D,podcastSeries\n`,
    });
    expect(entries).toEqual([]);
    expect(skipped.map(({ title, reason }) => [title, reason])).toEqual([
      ['A', 'It has no valid IMDb id.'],
      ['B', 'Its rating is not a number from 1 to 10.'],
      ['C', 'Its date in "Date Rated" is unreadable.'],
      ['D', 'It is a podcast.'],
    ]);
  });
});

describe('importing from IMDb', () => {
  it('previews what applying then does, and writes nothing until then', async () => {
    const preview = await run(false);
    expect(await database.rows()).toHaveLength(0);
    expect(ids(preview.created)).toEqual(['tt0000001', 'tt0000002', 'tt0000006']);
    expect(preview.skipped).toMatchObject([{ imdbId: 'tt0000005', title: 'Unknown Film' }]);

    expect(await run(true)).toEqual(preview);
    expect(await stored('1')).toMatchObject({
      media_type: 'movie',
      user_rating: 8,
      is_consumed: true,
      added_at: '2021-03-04T12:00:00.000Z',
    });
    expect(await stored('2')).toMatchObject({ media_type: 'tv', user_rating: 7 });
    expect(await stored('6')).toMatchObject({ user_rating: null, is_consumed: false });
  });

  it('creates and changes nothing the second time', async () => {
    await run(true);
    const before = structuredClone(await database.rows());
    const again = await run(true);
    expect(again).toMatchObject({ created: [], completed: [], different: [], failed: [] });
    expect(again.unchanged).toHaveLength(3);
    expect(await database.rows()).toEqual(before);
  });

  it('completes an unrated item and leaves rated ones alone', async () => {
    const added_at = '2019-01-01T00:00:00.000Z';
    await database.seed(
      { media_type: 'movie', external_id: '1', user_note: 'Mine.', added_at },
      { media_type: 'tv', external_id: '2', user_rating: 9, is_consumed: false }
    );
    const report = await run(true);
    expect(ids(report.completed)).toEqual(['tt0000001']);
    expect(await stored('1')).toMatchObject({
      user_rating: 8,
      is_consumed: true,
      user_note: 'Mine.',
      added_at,
    });
    expect(report.different).toMatchObject([{ imdbId: 'tt0000002', rating: 7, libraryRating: 9 }]);
    expect(await stored('2')).toMatchObject({ user_rating: 9, is_consumed: false });
  });

  it('goes on after a failure, and completes it when run again', async () => {
    nock.cleanAll();
    nock(TMDB).get('/3/find/tt0000001').query(true).reply(500, {});
    stubTmdb();
    const report = await run(true);
    expect(ids(report.failed)).toEqual(['tt0000001']);
    expect(JSON.stringify(report)).not.toContain('tmdb-secret-value');
    expect(ids(report.created)).toEqual(['tt0000002', 'tt0000006']);
    expect(ids((await run(true)).created)).toEqual(['tt0000001']);
  });

  it('stops before touching anything when the library cannot be read', async () => {
    database.failWith({ status: 500, body: {} });
    await expect(run(true)).rejects.toMatchObject({ code: 'unavailable' });
  });
});
