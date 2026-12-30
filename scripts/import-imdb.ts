/**
 * Imports IMDb ratings and watchlist into the library. See docs/library.md.
 *
 *   npm run library:import -- --ratings <file> --watchlist <file> [--apply]
 */

import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { summarizeError } from '../src/lib/errorSummary.js';
import { readImdbExports } from '../src/library/imdb-csv.js';
import { importFromImdb } from '../src/library/imdb-import.js';

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      ratings: { type: 'string' },
      watchlist: { type: 'string' },
      apply: { type: 'boolean', default: false },
    },
  });
  if (values.ratings === undefined && values.watchlist === undefined) {
    throw new Error('Pass --ratings <file>, --watchlist <file> or both.');
  }

  const read = (path: string | undefined): string | undefined =>
    path === undefined ? undefined : readFileSync(path, 'utf-8');
  const { entries, skipped } = readImdbExports({
    ratings: read(values.ratings),
    watchlist: read(values.watchlist),
  });

  console.log(`Database: ${process.env['SUPABASE_URL'] ?? '(SUPABASE_URL is not set)'}`);
  console.log(values.apply ? 'Applying…\n' : 'Preview: nothing will be written.\n');

  const report = await importFromImdb(entries, { apply: values.apply });
  report.skipped.unshift(...skipped);

  const section = <T extends { title: string; imdbId: string }>(
    name: string,
    rows: T[],
    detail: (row: T) => string
  ): void => {
    console.log(`${name}: ${rows.length}`);
    for (const row of rows) console.log(`  ${row.title} (${row.imdbId})${detail(row)}`);
  };
  const rating = (row: { rating: number | null }): string =>
    row.rating === null ? ' — pending' : ` — ${row.rating}`;
  const reason = (row: { reason: string }): string => ` — ${row.reason}`;

  section(values.apply ? 'Created' : 'To create', report.created, rating);
  section(values.apply ? 'Rated' : 'To rate', report.completed, rating);
  section(
    'Kept with a different rating',
    report.different,
    (row) => ` — library ${row.libraryRating}, IMDb ${row.rating}`
  );
  console.log(`Already in the library: ${report.unchanged.length}`);
  section('Skipped', report.skipped, reason);
  section('Failed', report.failed, reason);

  if (report.failed.length > 0) {
    console.error('\n✖ Some rows failed. Run the same command again to complete them.');
    process.exitCode = 1;
  } else if (!values.apply) {
    console.log('\nRun it again with --apply to write this.');
  }
}

main().catch((error: unknown) => {
  console.error(`✖ ${summarizeError(error)}`);
  process.exitCode = 1;
});
