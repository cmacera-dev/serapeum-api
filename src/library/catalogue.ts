import { GenkitError } from '@genkit-ai/core';
import { fetchBookById, fetchBookResults } from '../catalogue/books.js';
import { fetchGameById, fetchGameResults } from '../catalogue/games.js';
import { fetchMediaResults } from '../catalogue/media.js';
import { fetchMovieDetail, fetchTvDetail } from '../catalogue/media-detail.js';
import type { BookSearchResult } from '../schemas/book-schemas.js';
import { LibraryError } from './errors.js';
import { googleBooksScore, igdbScore, tmdbScore } from './score.js';
import type { CatalogueMatch, CatalogueRecord, MediaType, SearchCategory } from './types.js';

const TMDB_IMAGES = 'https://image.tmdb.org/t/p';

/** Reads the year off a `YYYY`, `YYYY-MM` or `YYYY-MM-DD` date. */
function yearOf(date: string | null | undefined): number | null {
  const match = /^(\d{4})/.exec(date ?? '');
  return match === null ? null : Number(match[1]);
}

function tmdbImage(size: string, path: string | null | undefined): string | null {
  return path ? `${TMDB_IMAGES}/${size}${path}` : null;
}

/** Google Books still hands out `http` image links, which iOS refuses to load. */
function bookImage(book: BookSearchResult): string | null {
  const link = book.imageLinks?.thumbnail ?? book.imageLinks?.smallThumbnail;
  return link === undefined ? null : link.replace(/^http:/, 'https:');
}

/** Language for saved titles: the caller's, else the deployment's, else English. */
export function resolveLanguage(language: string | undefined): string {
  return language ?? (process.env['LIBRARY_LANGUAGE']?.trim() || 'en');
}

async function fetchMedia(
  type: 'movie' | 'tv',
  id: string,
  language: string
): Promise<CatalogueRecord | null> {
  // `es-ES` also says which country's watch providers and age rating to keep.
  const region = language.split('-')[1];
  const input = { id: Number(id), language, ...(region === undefined ? {} : { region }) };

  let detail;
  try {
    detail = await (type === 'movie' ? fetchMovieDetail(input) : fetchTvDetail(input));
  } catch (error) {
    if (error instanceof GenkitError && error.status === 'NOT_FOUND') return null;
    throw error;
  }

  const [title, date] =
    detail.media_type === 'movie'
      ? [detail.title, detail.release_date]
      : [detail.name, detail.first_air_date];

  return {
    type,
    id: String(detail.id),
    title,
    year: yearOf(date),
    imageUrl: tmdbImage('w500', detail.poster_path),
    backdropUrl: tmdbImage('w780', detail.backdrop_path),
    catalogueScore: tmdbScore(detail.vote_average),
    details: detail as unknown as Record<string, unknown>,
  };
}

async function fetchBook(id: string): Promise<CatalogueRecord | null> {
  const book = await fetchBookById(id);
  if (book === null) return null;
  const image = bookImage(book);
  return {
    type: 'book',
    id: book.id,
    title: book.title,
    year: yearOf(book.publishedDate),
    imageUrl: image,
    backdropUrl: image,
    catalogueScore: googleBooksScore(book.averageRating),
    details: book as unknown as Record<string, unknown>,
  };
}

async function fetchGame(id: string): Promise<CatalogueRecord | null> {
  const game = await fetchGameById(Number(id));
  if (game === null) return null;
  return {
    type: 'game',
    id: String(game.id),
    title: game.name,
    year: yearOf(game.released),
    imageUrl: game.cover_url ?? null,
    backdropUrl: game.screenshots?.[0] ?? null,
    catalogueScore: igdbScore(game.rating, game.aggregated_rating),
    details: game as unknown as Record<string, unknown>,
  };
}

/** Fetches a title by its catalogue id, or null when the catalogue has none. */
export async function fetchRecord(
  type: MediaType,
  id: string,
  language: string
): Promise<CatalogueRecord | null> {
  try {
    if (type === 'book') return await fetchBook(id);
    if (type === 'game') return await fetchGame(id);
    return await fetchMedia(type, id, language);
  } catch (error) {
    throw new LibraryError('unavailable', 'The catalogue could not be reached. Try again later.', {
      cause: error,
    });
  }
}

export interface CataloguePage {
  results: CatalogueMatch[];
  hasMore: boolean;
}

async function searchCategory(
  category: SearchCategory,
  input: { query: string; page: number; language: string }
): Promise<CataloguePage> {
  if (category === 'books') {
    const page = await fetchBookResults(input);
    return {
      hasMore: page.hasMore,
      results: page.results.map((book) => ({
        type: 'book',
        id: book.id,
        title: book.title,
        year: yearOf(book.publishedDate),
        catalogueScore: googleBooksScore(book.averageRating),
        creators: book.authors,
        overview: book.description,
      })),
    };
  }

  if (category === 'games') {
    const page = await fetchGameResults(input);
    return {
      hasMore: page.hasMore,
      results: page.results.map((game) => ({
        type: 'game',
        id: String(game.id),
        title: game.name,
        year: yearOf(game.released),
        catalogueScore: igdbScore(game.rating, game.aggregated_rating),
        creators: game.developers,
        overview: game.summary,
      })),
    };
  }

  const page = await fetchMediaResults(input);
  return {
    hasMore: page.hasMore,
    results: page.results.map((media) => ({
      type: media.media_type,
      id: String(media.id),
      title: media.title ?? media.name ?? '',
      year: yearOf(media.release_date),
      catalogueScore: tmdbScore(media.vote_average),
      overview: media.overview,
    })),
  };
}

/** Longest overview returned: enough to recognise a title, not to fill a conversation. */
const OVERVIEW_LENGTH = 200;

export async function searchRecords(
  category: SearchCategory,
  input: { query: string; page: number; language: string }
): Promise<CataloguePage> {
  try {
    const { results, hasMore } = await searchCategory(category, input);
    return {
      hasMore,
      results: results.map((match) => ({
        ...match,
        overview: match.overview?.slice(0, OVERVIEW_LENGTH),
      })),
    };
  } catch (error) {
    throw new LibraryError('unavailable', 'The catalogue could not be reached. Try again later.', {
      cause: error,
    });
  }
}
