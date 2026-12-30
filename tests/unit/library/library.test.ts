import nock from 'nock';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  listLibrary,
  rateIfUnrated,
  removeItem,
  saveItem,
  saveReview,
  updateItem,
} from '../../../src/library/library.js';
import { onMovie, stubCatalogueKeys } from '../../library/catalogues.js';
import { startFakeDatabase, type FakeDatabase } from '../../library/fakeDatabase.js';
import { libraryScenarios } from '../../library/libraryScenarios.js';

let database: FakeDatabase;
const film = { type: 'movie', id: '550' } as const;
const row = { media_type: 'movie', external_id: '550', title: 'Film 550' };

beforeAll(async () => {
  database = await startFakeDatabase();
  nock.disableNetConnect();
  nock.enableNetConnect('127.0.0.1');
});

afterAll(async () => {
  await database.close();
  nock.enableNetConnect();
});

beforeEach(() => {
  vi.stubEnv('SUPABASE_URL', database.url);
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'database-secret-value');
});

afterEach(() => {
  nock.cleanAll();
  vi.unstubAllEnvs();
});

describe('library', () => {
  libraryScenarios(() => database);
});

describe('changes made at the same time', () => {
  beforeEach(async () => {
    await database.clear();
    stubCatalogueKeys();
  });

  const touch = (fields: object) => (rows: Record<string, unknown>[]) =>
    void Object.assign(rows[0] ?? {}, fields, { updated_at: 'later' });

  it('keeps a review that changed while it was being replaced', async () => {
    await database.seed({ ...row, user_note: 'Old.' });
    database.before('PATCH', touch({ user_note: 'Newer.' }));
    const replace = saveReview({ ...film, text: 'Mine.', replace: true });
    await expect(replace).rejects.toMatchObject({ code: 'conflict' });
    expect((await database.rows())[0]).toMatchObject({ user_note: 'Newer.' });
  });

  it('keeps an item that changed while it was being removed', async () => {
    await database.seed({ ...row, user_rating: 7 });
    database.before('DELETE', touch({ user_note: 'Just written.' }));
    const remove = removeItem({ ...film, confirm: true });
    await expect(remove).rejects.toMatchObject({ code: 'conflict' });
    expect(await database.rows()).toHaveLength(1);
  });

  it('returns the item somebody else saved first', async () => {
    onMovie(550);
    database.before('POST', (rows) => rows.push({ ...row, user_rating: 9 }));
    const { item, created } = await saveItem({ ...film, rating: 5 });
    expect(created).toBe(false);
    expect(item.rating).toBe(9);
  });

  it('rates an item for the importer only while it has no rating', async () => {
    await database.seed(row);
    expect(await rateIfUnrated(film, 7)).toMatchObject({ rating: 7, consumed: true });
    expect(await rateIfUnrated(film, 3)).toBeNull();
  });
});

describe('when the database fails', () => {
  beforeEach(() => database.clear());

  it.each([
    ['rejects', { status: 400, body: { code: '23514', message: 'row contains (secret review)' } }],
    ['is paused', { status: 540, body: 'paused' }],
  ])('reports it when it %s, without quoting it', async (_name, answer) => {
    database.failWith(answer);
    for (const action of [listLibrary(), updateItem({ ...film, rating: 7 })]) {
      const error = await action.catch((reason: unknown) => reason as Error);
      expect(error).toMatchObject({ code: 'unavailable' });
      expect(String((error as Error).cause)).not.toContain('secret review');
    }
  });

  it('reports a database out of reach and one that is not configured', async () => {
    vi.stubEnv('SUPABASE_URL', 'http://127.0.0.1:1');
    await expect(listLibrary()).rejects.toMatchObject({ code: 'unavailable' });
    vi.stubEnv('SUPABASE_URL', '');
    await expect(listLibrary()).rejects.toMatchObject({ code: 'unavailable' });
  });

  it('gives up on a database that does not answer', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(AbortSignal.abort());
    await expect(listLibrary()).rejects.toMatchObject({ code: 'unavailable' });
    timeout.mockRestore();
  });
});
