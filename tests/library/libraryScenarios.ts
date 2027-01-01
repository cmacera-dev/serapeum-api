/**
 * The scenarios of `openspec/specs/library`, written once and run twice: against the in-memory
 * database in the ordinary suite, and against a real one by `npm run test:db`.
 */
import nock from 'nock';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getItem,
  listLibrary,
  removeItem,
  saveItem,
  saveReview,
  searchCatalogue,
  updateItem,
} from '../../src/library/library.js';
import type { MediaType } from '../../src/library/types.js';
import {
  book,
  game,
  onBook,
  onGames,
  onMovie,
  onSeries,
  stubCatalogueKeys,
  TMDB,
} from './catalogues.js';
import type { Database } from './fakeDatabase.js';

const film = { type: 'movie', id: '550' } as const;

function row(fields: Record<string, unknown> = {}): Record<string, unknown> {
  return { media_type: 'movie', external_id: '550', title: 'Film 550', details: {}, ...fields };
}

const titles = (list: { items: { title: string }[] }): string[] =>
  list.items.map(({ title }) => title);

export function libraryScenarios(database: () => Database): void {
  beforeEach(async () => {
    nock.cleanAll();
    stubCatalogueKeys();
    vi.stubEnv('LIBRARY_LANGUAGE', '');
    await database().clear();
  });

  const stored = async (): Promise<Record<string, unknown>> => {
    const rows = await database().rows();
    expect(rows).toHaveLength(1);
    return rows[0] as Record<string, unknown>;
  };

  describe('identity', () => {
    it('keeps a film and a game that share an id apart', async () => {
      onMovie(550);
      onGames([game]);
      await saveItem(film);
      await saveItem({ type: 'game', id: '550' });
      expect((await listLibrary()).total).toBe(2);
    });

    it.each(['0550', '550/credits', '', '-1', '5.5'])('rejects the film id "%s"', async (id) => {
      await expect(saveItem({ type: 'movie', id })).rejects.toMatchObject({ code: 'invalid' });
    });

    it('rejects a book id that could leave its path', async () => {
      const save = saveItem({ type: 'book', id: '../volumes' });
      await expect(save).rejects.toMatchObject({ code: 'invalid' });
    });

    it('rejects an unknown type', async () => {
      const save = saveItem({ type: 'podcast' as MediaType, id: '1' });
      await expect(save).rejects.toMatchObject({ code: 'invalid' });
      expect(await database().rows()).toHaveLength(0);
    });
  });

  describe('saving', () => {
    it('takes a film from the catalogue, pending and unrated', async () => {
      onMovie(550);
      const { item, created } = await saveItem(film);
      expect(created).toBe(true);
      expect(item).toMatchObject({
        ...film,
        title: 'Film 550',
        year: 1999,
        imageUrl: 'https://image.tmdb.org/t/p/w500/poster.jpg',
        backdropUrl: 'https://image.tmdb.org/t/p/w780/backdrop.jpg',
        catalogueScore: 8.4,
        consumed: false,
        rating: null,
        review: null,
        details: { id: 550, release_date: '1999-10-15' },
      });
      expect(await getItem(film)).toEqual(item);
    });

    it('takes a series, a book and a game', async () => {
      onSeries(1396);
      onBook();
      onGames([game]);
      const tv = await saveItem({ type: 'tv', id: '1396' });
      expect(tv.item).toMatchObject({ title: 'Series 1396', year: 2008, catalogueScore: 8.9 });
      const read = await saveItem({ type: 'book', id: book.id });
      expect(read.item).toMatchObject({
        id: 'aB_-9',
        year: 1965,
        catalogueScore: 9,
        imageUrl: 'https://books.google.com/cover',
      });
      const played = await saveItem({ type: 'game', id: '550' });
      expect(played.item).toMatchObject({ year: 2015, catalogueScore: 8.7 });
    });

    it('saves with a rating as consumed', async () => {
      onMovie(550);
      const { item } = await saveItem({ ...film, rating: 8.5 });
      expect(item).toMatchObject({ rating: 8.5, consumed: true });
    });

    it('stores nothing when the catalogue has no such title', async () => {
      nock(TMDB).get('/3/movie/550').query(true).reply(404, {});
      onGames([]);
      await expect(saveItem(film)).rejects.toMatchObject({ code: 'not_found' });
      const save = saveItem({ type: 'game', id: '550' });
      await expect(save).rejects.toMatchObject({ code: 'not_found' });
      expect(await database().rows()).toHaveLength(0);
    });

    it('stores nothing when the catalogue fails', async () => {
      nock(TMDB).get('/3/movie/550').query(true).reply(500, {});
      await expect(saveItem(film)).rejects.toMatchObject({ code: 'unavailable' });
      expect(await database().rows()).toHaveLength(0);
    });

    it('asks for titles in the language given, else in the configured one', async () => {
      const languages: unknown[] = [];
      nock(TMDB)
        .get(/\/3\/movie\/\d+/)
        .times(3)
        .query((query) => languages.push(query['language']) > 0)
        .reply(404, {});
      await saveItem({ ...film, language: 'fr' }).catch(() => undefined);
      await saveItem(film).catch(() => undefined);
      vi.stubEnv('LIBRARY_LANGUAGE', 'es-ES');
      await saveItem(film).catch(() => undefined);
      expect(new Set(languages)).toEqual(new Set(['fr', 'en', 'es-ES']));
    });

    it('changes nothing when saved again', async () => {
      await database().seed(row({ user_rating: 9, is_consumed: true }));
      const { item, created } = await saveItem({ ...film, rating: 5 });
      expect(created).toBe(false);
      expect(item.rating).toBe(9);
      expect((await stored())['user_rating']).toBe(9);
    });

    it('keeps one item when saved twice at once', async () => {
      onMovie(550).persist();
      const saves = await Promise.all([saveItem(film), saveItem(film), saveItem(film)]);
      expect(saves.filter(({ created }) => created)).toHaveLength(1);
      await stored();
      nock.cleanAll();
    });
  });

  describe('rating and consumed mark', () => {
    it('rates and marks a pending item', async () => {
      await database().seed(row());
      const item = await updateItem({ ...film, rating: 8.5 });
      expect(item).toMatchObject({ rating: 8.5, consumed: true });
    });

    it.each([0.5, 10.1, 8.55, 0, Number.NaN])('rejects a rating of %s', async (rating) => {
      await database().seed(row({ user_rating: 6 }));
      const update = updateItem({ ...film, rating });
      await expect(update).rejects.toMatchObject({ code: 'invalid' });
      expect((await stored())['user_rating']).toBe(6);
    });

    it.each([1, 10, 8.1, 9.9])('accepts a rating of %s', async (rating) => {
      await database().seed(row());
      expect((await updateItem({ ...film, rating })).rating).toBe(rating);
    });

    it('stays consumed when the rating is cleared', async () => {
      await database().seed(row({ user_rating: 7, is_consumed: true }));
      const item = await updateItem({ ...film, rating: null });
      expect(item).toMatchObject({ rating: null, consumed: true });
    });

    it('keeps the rating when unmarked', async () => {
      await database().seed(row({ user_rating: 6, is_consumed: true, user_note: 'Fine.' }));
      const item = await updateItem({ ...film, consumed: false });
      expect(item).toMatchObject({ rating: 6, consumed: false, review: 'Fine.' });
    });

    it('rejects rating and unmarking at once', async () => {
      await database().seed(row({ is_consumed: true }));
      const contradiction = { ...film, rating: 7, consumed: false };
      await expect(updateItem(contradiction)).rejects.toMatchObject({ code: 'invalid' });
      await expect(saveItem(contradiction)).rejects.toMatchObject({ code: 'invalid' });
      expect(await stored()).toMatchObject({ user_rating: null, is_consumed: true });
    });

    it('rejects an update that changes nothing', async () => {
      await expect(updateItem(film)).rejects.toMatchObject({ code: 'invalid' });
    });

    it('does not create a missing item', async () => {
      await expect(updateItem({ ...film, rating: 7 })).rejects.toMatchObject({ code: 'not_found' });
      await expect(getItem(film)).rejects.toMatchObject({ code: 'not_found' });
      expect(await database().rows()).toHaveLength(0);
    });
  });

  describe('review', () => {
    it('saves the first one, trimmed, and nothing else', async () => {
      await database().seed(row());
      const saved = await saveReview({ ...film, text: '  Two\n\nparagraphs. \n' });
      expect(saved.previousReview).toBeNull();
      expect(saved.item).toMatchObject({
        review: 'Two\n\nparagraphs.',
        rating: null,
        consumed: false,
      });
    });

    it('accepts 20,000 characters and rejects one more', async () => {
      await database().seed(row());
      const long = saveReview({ ...film, text: 'ñ'.repeat(20_001) });
      await expect(long).rejects.toMatchObject({ code: 'invalid' });
      expect((await stored())['user_note']).toBeNull();
      const saved = await saveReview({ ...film, text: 'ñ'.repeat(20_000) });
      expect(saved.item.review).toHaveLength(20_000);
    });

    it('refuses to replace or clear one unless asked to, and gives it back', async () => {
      await database().seed(row({ user_note: 'Old.' }));
      for (const text of ['New.', '  ']) {
        await expect(saveReview({ ...film, text })).rejects.toMatchObject({
          code: 'refused',
          item: { review: 'Old.' },
        });
      }
      expect((await stored())['user_note']).toBe('Old.');
    });

    it('replaces and clears it when asked to, returning the previous text', async () => {
      await database().seed(row({ user_note: 'Old.' }));
      const replaced = await saveReview({ ...film, text: 'New.', replace: true });
      expect(replaced).toMatchObject({ previousReview: 'Old.', item: { review: 'New.' } });
      const cleared = await saveReview({ ...film, text: ' ', replace: true });
      expect(cleared).toMatchObject({ previousReview: 'New.', item: { review: null } });
    });

    it('leaves an item without a review alone when the text is blank', async () => {
      await database().seed(row());
      expect((await saveReview({ ...film, text: ' ' })).item.review).toBeNull();
    });

    it('says that a missing item is missing', async () => {
      for (const replace of [false, true]) {
        const save = saveReview({ ...film, text: 'Hello.', replace });
        await expect(save).rejects.toMatchObject({ code: 'not_found' });
      }
    });
  });

  describe('removal', () => {
    it('needs no confirmation when there is nothing to lose', async () => {
      await database().seed(row());
      expect((await removeItem(film)).title).toBe('Film 550');
      expect(await database().rows()).toHaveLength(0);
    });

    it.each([
      [{ user_rating: 7 }, 'rating of 7'],
      [{ user_note: 'Mine.' }, 'review'],
      [{ is_consumed: true }, 'consumed mark'],
    ])('refuses without confirmation when it would lose %o', async (fields, lost) => {
      await database().seed(row(fields));
      await expect(removeItem(film)).rejects.toMatchObject({
        code: 'refused',
        message: expect.stringContaining(lost),
      });
      await stored();
    });

    it('removes when confirmed and returns everything it held', async () => {
      await database().seed(row({ user_rating: 7, user_note: 'Mine.', is_consumed: true }));
      const removed = await removeItem({ ...film, confirm: true });
      expect(removed).toMatchObject({ rating: 7, review: 'Mine.', consumed: true, details: {} });
      expect(await database().rows()).toHaveLength(0);
    });

    it('says that a missing item is missing', async () => {
      await expect(removeItem(film)).rejects.toMatchObject({ code: 'not_found' });
      const confirmed = removeItem({ ...film, confirm: true });
      await expect(confirmed).rejects.toMatchObject({ code: 'not_found' });
    });
  });

  describe('listing', () => {
    const several = (): Promise<void> =>
      database().seed(
        row({ external_id: '1', title: 'Dune', is_consumed: true, user_rating: 7 }),
        row({ external_id: '2', title: 'arrival', catalogue_score: 7.6 }),
        row({ external_id: '3', title: 'Zodiac', media_type: 'tv', catalogue_score: 9 }),
        row({ external_id: '4', title: '100% Wolf', media_type: 'book' }),
        row({ external_id: '5', title: 'M*A*S*H', media_type: 'tv', user_rating: 10 }),
        row({ external_id: '6', title: '1000 Wolves', media_type: 'game' })
      );

    it('is empty, not an error, when the library is', async () => {
      expect(await listLibrary()).toEqual({ items: [], page: 1, total: 0, hasMore: false });
    });

    it('combines filters', async () => {
      await several();
      expect(titles(await listLibrary({ types: ['movie'], consumed: false }))).toEqual(['arrival']);
      expect((await listLibrary({ types: ['movie', 'tv'] })).total).toBe(4);
      expect(titles(await listLibrary({ rated: true, order: 'title' }))).toEqual([
        'Dune',
        'M*A*S*H',
      ]);
      expect((await listLibrary({ rated: false })).total).toBe(4);
    });

    it.each([
      ['dune', ['Dune']],
      ['100%', ['100% Wolf']],
      ['M*A*S*H', ['M*A*S*H']],
      ['.', []],
      ['\\', []],
      ['(', []],
    ])('finds the text %s literally', async (text, expected) => {
      await several();
      expect(titles(await listLibrary({ text }))).toEqual(expected);
    });

    it('finds text with accents and punctuation', async () => {
      await database().seed(row({ title: '¿Quién teme a "Virginia", Woolf? (1966)' }));
      for (const text of ['quién', '"virginia", woolf? (1966)']) {
        expect((await listLibrary({ text })).total).toBe(1);
      }
    });

    it('orders by each criterion, with missing scores last', async () => {
      await several();
      const first = async (order: 'title' | 'catalogue_score' | 'user_rating'): Promise<string[]> =>
        titles(await listLibrary({ order })).slice(0, 2);
      expect(await first('user_rating')).toEqual(['M*A*S*H', 'Dune']);
      expect(await first('catalogue_score')).toEqual(['Zodiac', 'arrival']);
      const byTitle = titles(await listLibrary({ order: 'title', types: ['movie', 'tv'] }));
      expect(byTitle).toEqual(['arrival', 'Dune', 'M*A*S*H', 'Zodiac']);
      const types = (await listLibrary({ order: 'type' })).items.map(({ type }) => type);
      expect(types).toEqual([...types].sort());
    });

    it('puts the newest first unless asked for the oldest', async () => {
      await database().seed(
        row({ external_id: '1', title: 'Old', added_at: '2020-01-01T00:00:00Z' }),
        row({ external_id: '2', title: 'New', added_at: '2024-01-01T00:00:00Z' })
      );
      expect(titles(await listLibrary())).toEqual(['New', 'Old']);
      expect(titles(await listLibrary({ order: 'oldest' }))).toEqual(['Old', 'New']);
    });

    it('neither repeats nor misses an item across pages of equal scores', async () => {
      const many = Array.from({ length: 120 }, (_, i) =>
        row({ external_id: String(i + 1), title: `Film ${i}`, user_rating: 7 })
      );
      await database().seed(...many);
      const seen = new Set<string>();
      for (const [page, size] of [
        [1, 50],
        [2, 50],
        [3, 20],
      ] as const) {
        const list = await listLibrary({ order: 'user_rating', page });
        expect(list).toMatchObject({ total: 120, hasMore: page < 3 });
        expect(list.items).toHaveLength(size);
        list.items.forEach(({ id }) => seen.add(id));
      }
      expect(seen.size).toBe(120);
      expect(await listLibrary({ page: 4 })).toMatchObject({ items: [], total: 120 });
    });

    it('says whether there is a review without returning it', async () => {
      await database().seed(row({ user_note: 'Mine.' }));
      const [item] = (await listLibrary()).items;
      expect(item).toMatchObject({ hasReview: true });
      expect(item).not.toHaveProperty('review');
      expect(item).not.toHaveProperty('details');
    });
  });

  describe('searching the catalogue', () => {
    const result = (id: number, fields = {}): Record<string, unknown> => ({
      id,
      media_type: 'movie',
      title: `Film ${id}`,
      release_date: '1999-10-15',
      poster_path: '/p.jpg',
      overview: 'Words. '.repeat(100),
      vote_count: 3,
      vote_average: 8.44,
      ...fields,
    });
    const onSearch = (results: unknown[], total_pages = 1): nock.Scope =>
      nock(TMDB)
        .get('/3/search/multi')
        .query(true)
        .reply(200, { results, total_pages, total_results: results.length });

    it('marks what is saved, comparing type as well as id', async () => {
      await database().seed(row(), row({ media_type: 'game', external_id: '551' }));
      onSearch([result(550), result(551), result(7, { media_type: 'tv', name: 'S' })]);
      const { results } = await searchCatalogue({ category: 'media', query: 'film' });
      expect(results.map(({ id, type, saved }) => [id, type, saved])).toEqual([
        ['550', 'movie', true],
        ['551', 'movie', false],
        ['7', 'tv', false],
      ]);
      expect(results[0]).toMatchObject({ year: 1999, catalogueScore: 8.4 });
      expect(results[0]?.overview).toHaveLength(200);
    });

    it('says there are more pages even when the filters empty this one', async () => {
      onSearch([result(1, { poster_path: null })], 3);
      const found = await searchCatalogue({ category: 'media', query: 'film' });
      expect(found).toEqual({ results: [], page: 1, hasMore: true });
    });

    it('answers an empty list when nothing matches', async () => {
      onGames([]);
      const found = await searchCatalogue({ category: 'games', query: 'nothing' });
      expect(found).toEqual({ results: [], page: 1, hasMore: false });
    });

    it('normalises the scores of games and books', async () => {
      onGames([game]);
      nock('https://www.googleapis.com')
        .get('/books/v1/volumes')
        .query(true)
        .reply(200, { totalItems: 1, items: [book] });
      const games = await searchCatalogue({ category: 'games', query: 'invented' });
      expect(games.results[0]).toMatchObject({ catalogueScore: 8.7, creators: ['Some Studio'] });
      const books = await searchCatalogue({ category: 'books', query: 'invented' });
      expect(books.results[0]).toMatchObject({ catalogueScore: 9, creators: ['Some Author'] });
    });

    it.each([
      { query: ' ' },
      { query: 'x'.repeat(201) },
      { query: 'x', page: 0 },
      { query: 'x', language: 'spanish' },
    ])('rejects %o', async (input) => {
      const search = searchCatalogue({ category: 'media', ...input });
      await expect(search).rejects.toMatchObject({ code: 'invalid' });
    });
  });
}
