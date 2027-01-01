/**
 * Brings each catalogue's score to the scale of the owner's rating.
 *
 * TMDB scores from 0 to 10, IGDB from 0 to 100 and Google Books from 0 to 5. All three report
 * 0, or nothing, when nobody has voted, which is not the same as a score of zero.
 */

function normalise(score: number | undefined, factor: number): number | null {
  if (score === undefined || !Number.isFinite(score) || score <= 0) return null;
  return Math.min(10, Math.round(score * factor * 10) / 10);
}

export function tmdbScore(voteAverage: number | undefined): number | null {
  return normalise(voteAverage, 1);
}

export function googleBooksScore(averageRating: number | undefined): number | null {
  return normalise(averageRating, 2);
}

/** Prefers the community score; critics are the fallback. */
export function igdbScore(
  community: number | undefined,
  critics: number | undefined
): number | null {
  return normalise(community, 0.1) ?? normalise(critics, 0.1);
}
