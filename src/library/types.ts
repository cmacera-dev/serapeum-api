export const MEDIA_TYPES = ['movie', 'tv', 'book', 'game'] as const;
export type MediaType = (typeof MEDIA_TYPES)[number];

/** What the catalogues can be searched by. TMDB returns films and series together. */
export const SEARCH_CATEGORIES = ['media', 'books', 'games'] as const;
export type SearchCategory = (typeof SEARCH_CATEGORIES)[number];

export const LIST_ORDERS = [
  'newest',
  'oldest',
  'title',
  'catalogue_score',
  'user_rating',
  'type',
] as const;
export type ListOrder = (typeof LIST_ORDERS)[number];

/** What a catalogue says about a title, in the library's own shape. */
export interface CatalogueRecord {
  type: MediaType;
  id: string;
  title: string;
  year: number | null;
  imageUrl: string | null;
  backdropUrl: string | null;
  /** 0 to 10 with one decimal, whatever scale the source uses. */
  catalogueScore: number | null;
  details: Record<string, unknown>;
}

/** A library item as the owner sees it. */
export interface LibraryItem extends CatalogueRecord {
  rating: number | null;
  review: string | null;
  consumed: boolean;
  addedAt: string;
}

/** A listed item. The review can be long, so a list only says whether there is one. */
export type LibraryListItem = Omit<LibraryItem, 'details' | 'review'> & { hasReview: boolean };

export interface CatalogueMatch {
  type: MediaType;
  id: string;
  title: string;
  year: number | null;
  catalogueScore: number | null;
  /** Authors or developers: what tells two titles with the same name apart. */
  creators?: string[];
  overview?: string;
}
