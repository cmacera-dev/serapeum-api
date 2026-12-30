import type { LibraryItem } from './types.js';

export type LibraryErrorCode = 'invalid' | 'not_found' | 'refused' | 'conflict' | 'unavailable';

/**
 * A failure the caller can be told about. Its message is written for whoever asked, so it
 * never carries upstream text; that stays in `cause`, for the log.
 */
export class LibraryError extends Error {
  readonly code: LibraryErrorCode;
  /** The stored item, when the request was refused to protect it. */
  readonly item: LibraryItem | undefined;

  constructor(
    code: LibraryErrorCode,
    message: string,
    options: { item?: LibraryItem; cause?: unknown } = {}
  ) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'LibraryError';
    this.code = code;
    this.item = options.item;
  }
}
