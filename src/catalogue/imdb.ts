import axios from 'axios';
import { withRetry } from '../lib/retry.js';

const TMDB_TIMEOUT = 5000;

interface FindResponse {
  movie_results?: { id: number }[];
  tv_results?: { id: number }[];
}

/** Finds the TMDB title for an IMDb id, or null when TMDB knows of no film or series. */
export async function findByImdbId(
  imdbId: string
): Promise<{ type: 'movie' | 'tv'; id: string } | null> {
  const apiKey = process.env['TMDB_API_KEY'];
  if (!apiKey) throw new Error('TMDB_API_KEY environment variable is not configured');

  const { data } = await withRetry(() =>
    axios.get<FindResponse>(`https://api.themoviedb.org/3/find/${encodeURIComponent(imdbId)}`, {
      params: { api_key: apiKey, external_source: 'imdb_id' },
      headers: { Accept: 'application/json' },
      timeout: TMDB_TIMEOUT,
    })
  );

  const movie = data.movie_results?.[0];
  if (movie !== undefined) return { type: 'movie', id: String(movie.id) };
  const series = data.tv_results?.[0];
  return series === undefined ? null : { type: 'tv', id: String(series.id) };
}
