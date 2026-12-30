import { findByImdbId } from '../catalogue/imdb.js';
import { summarizeError } from '../lib/errorSummary.js';
import type { ImdbEntry, SkippedRow } from './imdb-csv.js';
import { rateIfUnrated, saveItem, type ItemRef } from './library.js';
import { readAllRows } from './store.js';

export interface ImportReport {
  created: ImdbEntry[];
  /** Were in the library without a rating, and take the one from IMDb. */
  completed: ImdbEntry[];
  /** Already in the library, with nothing to add. */
  unchanged: ImdbEntry[];
  /** Rated differently in the library, whose rating stays. */
  different: (ImdbEntry & { libraryRating: number })[];
  skipped: SkippedRow[];
  failed: SkippedRow[];
}

/** Keeps well under the catalogue's limit of requests per second. */
const PAUSE_MS = 50;

const keyOf = ({ type, id }: ItemRef): string => `${type}:${id}`;

/**
 * Brings IMDb entries into the library, or with `apply: false` works out what that would do.
 * A row that fails is reported and the rest go on; running it again completes them.
 */
export async function importFromImdb(
  entries: ImdbEntry[],
  options: { apply: boolean; pauseMs?: number }
): Promise<ImportReport> {
  const report: ImportReport = {
    created: [],
    completed: [],
    unchanged: [],
    different: [],
    skipped: [],
    failed: [],
  };

  /** The rating of everything in the library, kept up to date as the import goes. */
  const ratings = new Map<string, number | null>();
  for await (const row of readAllRows('id,media_type,external_id,user_rating')) {
    ratings.set(`${row.media_type}:${row.external_id}`, row.user_rating);
  }

  const settle = (entry: ImdbEntry, libraryRating: number | null): void => {
    if (entry.rating !== null && libraryRating !== null && libraryRating !== entry.rating) {
      report.different.push({ ...entry, libraryRating });
    } else {
      report.unchanged.push(entry);
    }
  };

  const importOne = async (entry: ImdbEntry): Promise<void> => {
    const ref = await findByImdbId(entry.imdbId);
    if (ref === null) {
      report.skipped.push({ ...entry, reason: 'TMDB has no film or series for it.' });
      return;
    }

    let current = ratings.get(keyOf(ref));
    if (current === undefined) {
      if (options.apply) {
        const { item, created } = await saveItem({
          ...ref,
          addedAt: entry.addedAt,
          ...(entry.rating === null ? {} : { rating: entry.rating }),
        });
        // Not created means that someone saved it after the library was read.
        if (!created) current = item.rating;
      }
      if (current === undefined) {
        ratings.set(keyOf(ref), entry.rating);
        report.created.push(entry);
        return;
      }
    }

    if (current !== null || entry.rating === null) {
      settle(entry, current);
      return;
    }
    if (options.apply && (await rateIfUnrated(ref, entry.rating)) === null) {
      report.failed.push({ ...entry, reason: 'It changed during the import.' });
      return;
    }
    ratings.set(keyOf(ref), entry.rating);
    report.completed.push(entry);
  };

  for (const entry of entries) {
    try {
      await importOne(entry);
    } catch (error) {
      report.failed.push({ ...entry, reason: summarizeError(error) });
    }
    await new Promise((resolve) => setTimeout(resolve, options.pauseMs ?? PAUSE_MS));
  }

  return report;
}
