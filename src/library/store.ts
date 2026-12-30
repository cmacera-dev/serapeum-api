/**
 * The library table over Supabase's REST interface.
 *
 * `queryCache.ts` swallows its failures because a cache may. This never does: an unreachable
 * database reported as "no rows" would tell the owner their library is empty.
 */

import { LibraryError } from './errors.js';

const TIMEOUT_MS = 8000;

/** A row of `library_items`, as PostgREST returns it. */
export interface LibraryRow {
  id: string;
  media_type: 'movie' | 'tv' | 'book' | 'game';
  external_id: string;
  title: string;
  year: number | null;
  image_url: string | null;
  backdrop_url: string | null;
  catalogue_score: number | null;
  details: Record<string, unknown>;
  user_rating: number | null;
  user_note: string | null;
  is_consumed: boolean;
  added_at: string;
  updated_at: string;
}

/** Every column but `title_sort`, which the database derives and refuses to be given. */
export const ROW_COLUMNS =
  'id,media_type,external_id,title,year,image_url,backdrop_url,catalogue_score,details,user_rating,user_note,is_consumed,added_at,updated_at';

const LIST_COLUMNS = ROW_COLUMNS.replace('details,', '');

export type Filters = Record<string, string>;

function unavailable(cause: unknown): LibraryError {
  return new LibraryError('unavailable', 'The library could not be reached. Try again later.', {
    cause,
  });
}

function connection(): { url: string; key: string } {
  const url = process.env['SUPABASE_URL'];
  const key = process.env['SUPABASE_SERVICE_ROLE_KEY'];
  if (!url || !key) {
    throw unavailable(new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required'));
  }
  return { url, key };
}

async function send(
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  query: Filters,
  options: { body?: unknown; prefer?: string } = {}
): Promise<Response> {
  const { url, key } = connection();
  try {
    return await fetch(`${url}/rest/v1/library_items?${new URLSearchParams(query).toString()}`, {
      method,
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        ...(options.prefer === undefined ? {} : { Prefer: options.prefer }),
      },
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    throw unavailable(error);
  }
}

/**
 * Keeps only the database's error code. Its `message` and `details` quote the rejected row,
 * and a row holds the owner's review.
 */
async function rejection(response: Response): Promise<LibraryError> {
  const body = (await response.json().catch(() => null)) as { code?: unknown } | null;
  const code = typeof body?.code === 'string' ? body.code : 'unknown';
  return unavailable(new Error(`Supabase answered ${response.status} (code ${code})`));
}

async function rows<T>(response: Response): Promise<T[]> {
  if (!response.ok) throw await rejection(response);
  try {
    return (await response.json()) as T[];
  } catch (error) {
    throw unavailable(error);
  }
}

/** Filters that name one item. */
export function itemKey(type: string, externalId: string): Filters {
  return { media_type: `eq.${type}`, external_id: `eq.${externalId}` };
}

export async function selectOne(key: Filters): Promise<LibraryRow | null> {
  const found = await rows<LibraryRow>(await send('GET', { ...key, select: ROW_COLUMNS }));
  return found[0] ?? null;
}

export async function selectAll<T>(filters: Filters): Promise<T[]> {
  return rows<T>(await send('GET', filters));
}

/** Inserts a row, or returns null when that item is already there. */
export async function insertNew(
  row: Omit<LibraryRow, 'id' | 'added_at' | 'updated_at'> & { added_at?: string }
): Promise<LibraryRow | null> {
  const inserted = await rows<LibraryRow>(
    await send(
      'POST',
      { on_conflict: 'media_type,external_id', select: ROW_COLUMNS },
      { body: row, prefer: 'resolution=ignore-duplicates,return=representation' }
    )
  );
  return inserted[0] ?? null;
}

/** Updates the item that still matches every filter, or returns null when none does. */
export async function updateWhere(
  filters: Filters,
  changes: Partial<LibraryRow>
): Promise<LibraryRow | null> {
  const updated = await rows<LibraryRow>(
    await send(
      'PATCH',
      { ...filters, select: ROW_COLUMNS },
      { body: changes, prefer: 'return=representation' }
    )
  );
  return updated[0] ?? null;
}

/** Deletes the item that still matches every filter, or returns null when none does. */
export async function deleteWhere(filters: Filters): Promise<LibraryRow | null> {
  const deleted = await rows<LibraryRow>(
    await send('DELETE', { ...filters, select: ROW_COLUMNS }, { prefer: 'return=representation' })
  );
  return deleted[0] ?? null;
}

export async function selectPage(
  filters: Filters,
  order: string,
  page: { limit: number; offset: number }
): Promise<{ rows: Omit<LibraryRow, 'details'>[]; total: number }> {
  const response = await send(
    'GET',
    {
      ...filters,
      select: LIST_COLUMNS,
      order,
      limit: String(page.limit),
      offset: String(page.offset),
    },
    { prefer: 'count=exact' }
  );

  // `Content-Range` is `0-49/123`, or `*/123` when the page holds nothing.
  const total = Number(response.headers.get('content-range')?.split('/')[1]);

  // PostgREST answers 416 to a page past the end, which here is just an empty page.
  if (response.status === 416) return { rows: [], total: Number.isFinite(total) ? total : 0 };

  const found = await rows<Omit<LibraryRow, 'details'>>(response);
  if (!Number.isFinite(total)) throw unavailable(new Error('Supabase returned no row count'));
  return { rows: found, total };
}

/** Below the 1,000 rows at which Supabase cuts an answer short without saying so. */
const BATCH_SIZE = 500;

/** Reads the whole table in batches. `columns` must include `id`, which the batches follow. */
export async function* readAllRows(columns: string): AsyncGenerator<LibraryRow> {
  let after: string | undefined;
  for (;;) {
    const batch = await selectAll<LibraryRow>({
      select: columns,
      order: 'id.asc',
      limit: String(BATCH_SIZE),
      ...(after === undefined ? {} : { id: `gt.${after}` }),
    });
    yield* batch;
    after = batch.at(-1)?.id;
    // Until an empty batch: a project may be set to return fewer rows than asked for.
    if (after === undefined) return;
  }
}
