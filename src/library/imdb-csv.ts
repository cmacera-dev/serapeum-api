import { parse } from 'csv-parse/sync';

/** One title from an IMDb export. A null rating means it comes from the watchlist. */
export interface ImdbEntry {
  imdbId: string;
  title: string;
  rating: number | null;
  /** When it was rated or added to the watchlist, as an ISO timestamp. */
  addedAt: string;
}

export interface SkippedRow {
  imdbId: string;
  title: string;
  reason: string;
}

type Row = Record<string, string>;

/** Reads the rows of an export, or throws naming the columns it lacks. */
function readRows(csv: string, name: string, needed: string[]): Row[] {
  let columns: string[] = [];
  let rows: Row[];
  try {
    rows = parse<Row>(csv, {
      bom: true,
      skip_empty_lines: true,
      columns: (header) => (columns = header.map((column) => column.trim())),
    });
  } catch (error) {
    throw new Error(`The ${name} file is not a readable CSV.`, { cause: error });
  }

  const missing = needed.filter((column) => !columns.includes(column));
  if (missing.length > 0) {
    throw new Error(
      `The ${name} file is not an IMDb export. Missing columns: ${missing.join(', ')}.`
    );
  }
  return rows;
}

/** IMDb has written types as `TV Episode` and as `tvEpisode`. */
function unwantedType(titleType: string): string | null {
  const type = titleType.toLowerCase().replace(/[^a-z]/g, '');
  if (type === 'videogame') return 'It is a game.';
  if (type === 'tvepisode') return 'It is a single episode.';
  if (type.startsWith('podcast')) return 'It is a podcast.';
  return null;
}

/** Noon, so that the day is the same one wherever the owner reads it from. */
function toTimestamp(date: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const parsed = new Date(`${date}T12:00:00.000Z`);
  // `new Date` turns 30 February into 1 March.
  return Number.isNaN(parsed.getTime()) || !parsed.toISOString().startsWith(date)
    ? null
    : parsed.toISOString();
}

/** Reads both exports into one entry per title. A title in both counts as rated. */
export function readImdbExports(files: { ratings?: string; watchlist?: string }): {
  entries: ImdbEntry[];
  skipped: SkippedRow[];
} {
  const common = ['Const', 'Title', 'Title Type'];
  const sources = [
    {
      rows:
        files.ratings === undefined
          ? []
          : readRows(files.ratings, 'ratings', [...common, 'Your Rating', 'Date Rated']),
      date: 'Date Rated',
      rated: true,
    },
    {
      rows:
        files.watchlist === undefined
          ? []
          : readRows(files.watchlist, 'watchlist', [...common, 'Created']),
      date: 'Created',
      rated: false,
    },
  ];

  const entries = new Map<string, ImdbEntry>();
  const skipped: SkippedRow[] = [];

  for (const { rows, date, rated } of sources) {
    for (const row of rows) {
      const imdbId = row['Const']?.trim() ?? '';
      const title = row['Title']?.trim() ?? '';
      if (entries.has(imdbId)) continue;

      const rating = Number(row['Your Rating']);
      const addedAt = toTimestamp(row[date]?.trim() ?? '');
      let reason = unwantedType(row['Title Type'] ?? '');
      if (!/^tt\d+$/.test(imdbId)) reason = 'It has no valid IMDb id.';
      else if (
        reason === null &&
        rated &&
        !(Number.isInteger(rating) && rating >= 1 && rating <= 10)
      )
        reason = 'Its rating is not a number from 1 to 10.';
      else if (reason === null && addedAt === null) reason = `Its date in "${date}" is unreadable.`;

      if (reason !== null || addedAt === null) {
        skipped.push({ imdbId, title, reason: reason ?? '' });
      } else {
        entries.set(imdbId, { imdbId, title, rating: rated ? rating : null, addedAt });
      }
    }
  }

  return { entries: [...entries.values()], skipped };
}
