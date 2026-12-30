/**
 * The library's rules. Every client goes through these functions — Claude over MCP today, the
 * app's own routes later — so a rule written here holds for all of them.
 */

import { fetchRecord, resolveLanguage, searchRecords } from './catalogue.js';
import { LibraryError } from './errors.js';
import {
  deleteWhere,
  insertNew,
  itemKey,
  selectAll,
  selectOne,
  selectPage,
  updateWhere,
  type Filters,
  type LibraryRow,
} from './store.js';
import {
  MEDIA_TYPES,
  type CatalogueMatch,
  type LibraryItem,
  type LibraryListItem,
  type ListOrder,
  type MediaType,
  type SearchCategory,
} from './types.js';

export const PAGE_SIZE = 50;
export const REVIEW_MAX_LENGTH = 20_000;
const TEXT_MAX_LENGTH = 200;

export interface ItemRef {
  type: MediaType;
  id: string;
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

function invalid(message: string): LibraryError {
  return new LibraryError('invalid', message);
}

/**
 * Ids end up in upstream paths and queries, so only the shapes the catalogues use get through.
 * Leading zeros are refused because `0550` and `550` would be one title saved twice.
 */
function checkRef({ type, id }: ItemRef): void {
  if (!MEDIA_TYPES.includes(type)) {
    throw invalid(`Unknown type. Use one of: ${MEDIA_TYPES.join(', ')}.`);
  }
  const valid = type === 'book' ? /^[A-Za-z0-9_-]{1,64}$/ : /^[1-9]\d{0,9}$/;
  if (!valid.test(id)) {
    throw invalid('That is not a catalogue id. Search the catalogue to get one.');
  }
}

/** Rejects instead of rounding: the owner should never find a rating they did not give. */
function checkRating(rating: number): void {
  const oneDecimal = Number.isFinite(rating) && Number(rating.toFixed(1)) === rating;
  if (!oneDecimal || rating < 1 || rating > 10) {
    throw invalid('A rating goes from 1 to 10 with at most one decimal.');
  }
}

function checkRatingAgainstMark(rating: number | null | undefined, consumed?: boolean): void {
  if (typeof rating !== 'number') return;
  checkRating(rating);
  if (consumed === false) {
    throw invalid('A rated item is always consumed. Send the rating or consumed: false, not both.');
  }
}

function checkPage(page: number): void {
  if (!Number.isInteger(page) || page < 1 || page > 1000) {
    throw invalid('The page is a whole number from 1 to 1000.');
  }
}

function checkLanguage(language: string | undefined): void {
  if (language !== undefined && !/^[a-z]{2}(-[A-Z]{2})?$/.test(language)) {
    throw invalid('The language is a code such as `es` or `es-ES`.');
  }
}

function checkText(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length > TEXT_MAX_LENGTH || trimmed.includes('\0')) {
    throw invalid(`The text to look for has at most ${TEXT_MAX_LENGTH} characters.`);
  }
  return trimmed;
}

// ---------------------------------------------------------------------------
// Rows to items
// ---------------------------------------------------------------------------

function toItem(row: LibraryRow): LibraryItem {
  return {
    type: row.media_type,
    id: row.external_id,
    title: row.title,
    year: row.year,
    rating: row.user_rating,
    consumed: row.is_consumed,
    review: row.user_note,
    catalogueScore: row.catalogue_score,
    addedAt: row.added_at,
    imageUrl: row.image_url,
    backdropUrl: row.backdrop_url,
    details: row.details,
  };
}

function toListItem(row: Omit<LibraryRow, 'details'>): LibraryListItem {
  return {
    type: row.media_type,
    id: row.external_id,
    title: row.title,
    year: row.year,
    rating: row.user_rating,
    consumed: row.is_consumed,
    hasReview: row.user_note !== null,
    catalogueScore: row.catalogue_score,
    addedAt: row.added_at,
    imageUrl: row.image_url,
    backdropUrl: row.backdrop_url,
  };
}

function notFound(): LibraryError {
  return new LibraryError('not_found', 'That item is not in the library.');
}

function conflict(): LibraryError {
  return new LibraryError(
    'conflict',
    'The item changed while this was being done, so nothing was changed. Read it and try again.'
  );
}

async function readRow(ref: ItemRef): Promise<LibraryRow> {
  const row = await selectOne(itemKey(ref.type, ref.id));
  if (row === null) throw notFound();
  return row;
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

export async function searchCatalogue(input: {
  category: SearchCategory;
  query: string;
  page?: number;
  language?: string;
}): Promise<{ results: (CatalogueMatch & { saved: boolean })[]; page: number; hasMore: boolean }> {
  const page = input.page ?? 1;
  const query = checkText(input.query);
  if (query === '') throw invalid('Say what title to look for.');
  checkPage(page);
  checkLanguage(input.language);

  const { results, hasMore } = await searchRecords(input.category, {
    query,
    page,
    language: resolveLanguage(input.language),
  });
  if (results.length === 0) return { results: [], page, hasMore };

  const ids = results.map(({ id }) => `"${id}"`).join(',');
  const saved = await selectAll<Pick<LibraryRow, 'media_type' | 'external_id'>>({
    select: 'media_type,external_id',
    external_id: `in.(${ids})`,
  });
  // Compared as pairs: a film and a game can share an id.
  const pairs = new Set(saved.map((row) => `${row.media_type}:${row.external_id}`));

  return {
    results: results.map((match) => ({ ...match, saved: pairs.has(`${match.type}:${match.id}`) })),
    page,
    hasMore,
  };
}

/** Every order ends in `id`, so equal values cannot repeat or skip an item across pages. */
const ORDERS: Record<ListOrder, string> = {
  newest: 'added_at.desc,id.asc',
  oldest: 'added_at.asc,id.asc',
  title: 'title_sort.asc,id.asc',
  catalogue_score: 'catalogue_score.desc.nullslast,id.asc',
  user_rating: 'user_rating.desc.nullslast,id.asc',
  type: 'media_type.asc,title_sort.asc,id.asc',
};

export async function listLibrary(
  input: {
    types?: MediaType[];
    text?: string;
    consumed?: boolean;
    rated?: boolean;
    order?: ListOrder;
    page?: number;
  } = {}
): Promise<{ items: LibraryListItem[]; page: number; total: number; hasMore: boolean }> {
  const page = input.page ?? 1;
  checkPage(page);

  const filters: Filters = {};
  if (input.types !== undefined && input.types.length > 0) {
    if (!input.types.every((type) => MEDIA_TYPES.includes(type))) throw invalid('Unknown type.');
    filters['media_type'] = `in.(${input.types.join(',')})`;
  }
  const text = checkText(input.text ?? '');
  if (text !== '') {
    // A regular expression with everything escaped, not `ilike`: PostgREST reads `*` there as
    // a wildcard and offers no way to mean the character.
    filters['title'] = `imatch.${text.replace(/[^\p{L}\p{M}\p{N}\s]/gu, '\\$&')}`;
  }
  if (input.consumed !== undefined) filters['is_consumed'] = `is.${input.consumed}`;
  if (input.rated !== undefined) filters['user_rating'] = input.rated ? 'not.is.null' : 'is.null';

  const offset = (page - 1) * PAGE_SIZE;
  const found = await selectPage(filters, ORDERS[input.order ?? 'newest'], {
    limit: PAGE_SIZE,
    offset,
  });
  return {
    items: found.rows.map(toListItem),
    page,
    total: found.total,
    hasMore: offset + found.rows.length < found.total && found.rows.length > 0,
  };
}

export async function getItem(ref: ItemRef): Promise<LibraryItem> {
  checkRef(ref);
  return toItem(await readRow(ref));
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

/**
 * Saves a title from its catalogue id. An item already in the library comes back unchanged
 * with `created: false`, whatever rating or mark came with the request.
 *
 * `addedAt` is for the importer, which knows when the owner rated the title elsewhere.
 */
export async function saveItem(
  input: ItemRef & { rating?: number; consumed?: boolean; language?: string; addedAt?: string }
): Promise<{ item: LibraryItem; created: boolean }> {
  checkRef(input);
  checkRatingAgainstMark(input.rating, input.consumed);
  checkLanguage(input.language);

  const existing = await selectOne(itemKey(input.type, input.id));
  if (existing !== null) return { item: toItem(existing), created: false };

  const record = await fetchRecord(input.type, input.id, resolveLanguage(input.language));
  if (record === null) {
    throw new LibraryError('not_found', 'The catalogue has no title with that type and id.');
  }

  const inserted = await insertNew({
    media_type: record.type,
    external_id: record.id,
    title: record.title,
    year: record.year,
    image_url: record.imageUrl,
    backdrop_url: record.backdropUrl,
    catalogue_score: record.catalogueScore,
    details: record.details,
    user_rating: input.rating ?? null,
    user_note: null,
    is_consumed: input.rating !== undefined || input.consumed === true,
    ...(input.addedAt === undefined ? {} : { added_at: input.addedAt }),
  });
  if (inserted !== null) return { item: toItem(inserted), created: true };

  // Someone saved it between the first read and the insert.
  const current = await selectOne(itemKey(record.type, record.id));
  if (current === null) throw conflict();
  return { item: toItem(current), created: false };
}

/** Sets or clears the rating, sets or unsets the consumed mark, or both. */
export async function updateItem(
  input: ItemRef & { rating?: number | null; consumed?: boolean }
): Promise<LibraryItem> {
  checkRef(input);
  if (input.rating === undefined && input.consumed === undefined) {
    throw invalid('Say what to change: the rating, the consumed mark or both.');
  }
  checkRatingAgainstMark(input.rating, input.consumed);

  const changes: Partial<LibraryRow> = {};
  if (input.rating !== undefined) changes.user_rating = input.rating;
  if (input.consumed !== undefined) changes.is_consumed = input.consumed;
  if (typeof input.rating === 'number') changes.is_consumed = true;

  const updated = await updateWhere(itemKey(input.type, input.id), changes);
  if (updated === null) throw notFound();
  return toItem(updated);
}

/** Gives a rating to an item that has none, for the importer. Null when it already had one. */
export async function rateIfUnrated(ref: ItemRef, rating: number): Promise<LibraryItem | null> {
  checkRef(ref);
  checkRating(rating);
  const updated = await updateWhere(
    { ...itemKey(ref.type, ref.id), user_rating: 'is.null' },
    { user_rating: rating, is_consumed: true }
  );
  return updated === null ? null : toItem(updated);
}

/**
 * Saves the review, or clears it when the text is blank. An existing review is only replaced or
 * cleared when `replace` says so, and then its text comes back in `previousReview`.
 */
export async function saveReview(
  input: ItemRef & { text: string; replace?: boolean }
): Promise<{ item: LibraryItem; previousReview: string | null }> {
  checkRef(input);
  const text = input.text.trim();
  if (text.length > REVIEW_MAX_LENGTH) {
    throw invalid(
      `The review has ${text.length} characters and the limit is ${REVIEW_MAX_LENGTH}. Nothing was saved.`
    );
  }
  if (text.includes('\0')) throw invalid('The review contains a character that cannot be stored.');
  const review = text === '' ? null : text;
  const key = itemKey(input.type, input.id);

  if (input.replace !== true) {
    const updated =
      review === null
        ? null
        : await updateWhere({ ...key, user_note: 'is.null' }, { user_note: review });
    if (updated !== null) return { item: toItem(updated), previousReview: null };

    // Nothing was written, which alone does not say why.
    const current = await readRow(input);
    if (current.user_note !== null) {
      throw new LibraryError(
        'refused',
        `"${current.title}" already has a review, and it was kept. Replacing or clearing it has to be asked for with replace: true.`,
        { item: toItem(current) }
      );
    }
    if (review === null) return { item: toItem(current), previousReview: null };
    throw conflict();
  }

  const current = await readRow(input);
  const updated = await updateWhere(
    { ...key, updated_at: `eq.${current.updated_at}` },
    { user_note: review }
  );
  if (updated === null) throw conflict();
  return { item: toItem(updated), previousReview: current.user_note };
}

function describeOwnerData(row: LibraryRow): string {
  return [
    row.user_rating === null ? null : `its rating of ${row.user_rating}`,
    row.user_note === null ? null : 'its review',
    row.is_consumed ? 'the consumed mark' : null,
  ]
    .filter((part) => part !== null)
    .join(', ');
}

/** Removes an item for good and returns it. Owner data on it needs `confirm`. */
export async function removeItem(input: ItemRef & { confirm?: boolean }): Promise<LibraryItem> {
  checkRef(input);
  const key = itemKey(input.type, input.id);

  if (input.confirm !== true) {
    const deleted = await deleteWhere({
      ...key,
      user_rating: 'is.null',
      user_note: 'is.null',
      is_consumed: 'is.false',
    });
    if (deleted !== null) return toItem(deleted);

    const current = await readRow(input);
    const lost = describeOwnerData(current);
    if (lost === '') throw conflict();
    throw new LibraryError(
      'refused',
      `"${current.title}" was not removed. Removing it loses ${lost} for good, so it needs confirm: true.`,
      { item: toItem(current) }
    );
  }

  const current = await readRow(input);
  const deleted = await deleteWhere({ ...key, updated_at: `eq.${current.updated_at}` });
  if (deleted === null) throw conflict();
  return toItem(deleted);
}
