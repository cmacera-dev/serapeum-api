import nock from 'nock';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchBookById } from '../../../src/catalogue/books.js';
import { fetchGameById } from '../../../src/catalogue/games.js';
import { BOOKS, game, onBook, onGames, stubCatalogueKeys } from '../../library/catalogues.js';

beforeEach(stubCatalogueKeys);
afterEach(() => {
  nock.cleanAll();
  vi.unstubAllEnvs();
});

describe('fetchBookById', () => {
  it('returns the book, or null when there is none', async () => {
    onBook();
    expect(await fetchBookById('aB_-9')).toMatchObject({ title: 'Invented Book' });
    nock(BOOKS).get('/books/v1/volumes/none').query(true).reply(404, {});
    expect(await fetchBookById('none')).toBeNull();
  });

  it('throws when Google Books fails or has no key', async () => {
    nock(BOOKS).get('/books/v1/volumes/x').query(true).reply(500, {});
    await expect(fetchBookById('x')).rejects.toThrow('Google Books');
    vi.stubEnv('GOOGLE_BOOKS_API_KEY', '');
    await expect(fetchBookById('x')).rejects.toThrow('not configured');
  });
});

describe('fetchGameById', () => {
  it('returns the game, or null when there is none', async () => {
    onGames([game]);
    expect(await fetchGameById(550)).toMatchObject({ name: 'Invented Game' });
    onGames([]);
    expect(await fetchGameById(1)).toBeNull();
  });

  it('never sends an id that is not a positive whole number', async () => {
    for (const id of [Number.NaN, -1, 1.5]) expect(await fetchGameById(id)).toBeNull();
  });

  it('throws when IGDB fails', async () => {
    onGames([], 500);
    await expect(fetchGameById(550)).rejects.toThrow('IGDB');
  });
});
