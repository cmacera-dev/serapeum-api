/** Stand-ins for the catalogues, with invented titles. */
import nock from 'nock';
import { vi } from 'vitest';

export const TMDB = 'https://api.themoviedb.org';
export const BOOKS = 'https://www.googleapis.com';
export const IGDB = 'https://api.igdb.com';

export const SECRETS = {
  TMDB_API_KEY: 'tmdb-secret-value',
  GOOGLE_BOOKS_API_KEY: 'books-secret-value',
  IGDB_CLIENT_ID: 'igdb-client-value',
  IGDB_CLIENT_SECRET: 'igdb-secret-value',
};

export function stubCatalogueKeys(): void {
  for (const [name, value] of Object.entries(SECRETS)) vi.stubEnv(name, value);
}

const tmdbExtras = {
  genres: [],
  credits: { cast: [] },
  videos: { results: [] },
  poster_path: '/poster.jpg',
  backdrop_path: '/backdrop.jpg',
};

export function movie(id: number, fields: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    ...tmdbExtras,
    id,
    title: `Film ${id}`,
    release_date: '1999-10-15',
    vote_average: 8.44,
    ...fields,
  };
}

export function series(id: number, fields: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    ...tmdbExtras,
    id,
    name: `Series ${id}`,
    first_air_date: '2008-01-20',
    vote_average: 8.9,
    seasons: [],
    networks: [],
    created_by: [],
    ...fields,
  };
}

export const game = {
  id: 550,
  name: 'Invented Game',
  summary: 'A game.',
  rating: 87.3,
  aggregated_rating: 60,
  first_release_date: 1431993600,
  cover: { image_id: 'co1' },
  screenshots: [{ image_id: 'sc1' }],
  involved_companies: [{ company: { name: 'Some Studio' }, developer: true, publisher: false }],
};

export const book = {
  id: 'aB_-9',
  volumeInfo: {
    title: 'Invented Book',
    authors: ['Some Author'],
    publishedDate: '1965-08',
    description: 'A book.',
    averageRating: 4.5,
    imageLinks: { thumbnail: 'http://books.google.com/cover' },
  },
};

export function onMovie(id: number, fields?: Record<string, unknown>): nock.Scope {
  return nock(TMDB).get(`/3/movie/${id}`).query(true).reply(200, movie(id, fields));
}

export function onSeries(id: number, fields?: Record<string, unknown>): nock.Scope {
  return nock(TMDB).get(`/3/tv/${id}`).query(true).reply(200, series(id, fields));
}

export function onGames(games: unknown[], status = 200): nock.Scope {
  nock('https://id.twitch.tv')
    .post('/oauth2/token')
    .optionally()
    .reply(200, { access_token: 'igdb-token', expires_in: 3600, token_type: 'bearer' });
  return nock(IGDB).post('/v4/games').reply(status, games);
}

export function onBook(): nock.Scope {
  return nock(BOOKS).get('/books/v1/volumes/aB_-9').query(true).reply(200, book);
}
