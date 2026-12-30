/**
 * The library as MCP tools. An adapter: it describes the actions to Claude and turns their
 * results into text. The rules are in `src/library/library.ts`.
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { summarizeError } from '../lib/errorSummary.js';
import { LibraryError } from '../library/errors.js';
import {
  getItem,
  listLibrary,
  PAGE_SIZE,
  removeItem,
  REVIEW_MAX_LENGTH,
  saveItem,
  saveReview,
  searchCatalogue,
  updateItem,
} from '../library/library.js';
import { LIST_ORDERS, MEDIA_TYPES, SEARCH_CATEGORIES, type LibraryItem } from '../library/types.js';

const INSTRUCTIONS = `The owner's personal library of films, series, books and games: what they have watched, read or played, their ratings from 1 to 10 and their reviews.

Items are identified by type and catalogue id. Get them from list_library for something already saved, or from search_catalog otherwise. When several titles could be the one meant, ask.
A review is the owner's own writing: save it only once they have approved the text.
Pass replace or confirm only when the owner has asked for that exact loss.`;

const item = {
  type: z.enum(MEDIA_TYPES),
  id: z.string().describe('Catalogue id, as given by search_catalog or list_library'),
};
const rating = z.number().describe('From 1 to 10, with at most one decimal');
const language = z
  .string()
  .optional()
  .describe('Language of titles, such as `es` or `es-ES`. Leave out for the owner’s default');
const page = z.number().int().optional().describe('Starts at 1');

/** The catalogue record is long, so only `get_item` and `remove_item` return it. */
function brief({ details: _details, ...rest }: LibraryItem): Omit<LibraryItem, 'details'> {
  return rest;
}

function text(value: unknown, isError = false): CallToolResult {
  return {
    content: [
      { type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) },
    ],
    ...(isError ? { isError } : {}),
  };
}

/** Runs an action and answers its failure in words, keeping the detail for the server log. */
async function answer(tool: string, action: () => Promise<unknown>): Promise<CallToolResult> {
  try {
    return text(await action());
  } catch (error) {
    if (!(error instanceof LibraryError)) {
      console.error(`[MCP] ${tool} failed: ${summarizeError(error)}`);
      return text('Something went wrong and the request was not completed.', true);
    }
    if (error.code === 'unavailable') {
      console.error(`[MCP] ${tool} failed: ${summarizeError(error)}`);
    }
    return text(
      error.item === undefined
        ? error.message
        : `${error.message}\n\n${JSON.stringify(brief(error.item), null, 2)}`,
      true
    );
  }
}

const readOnly = { readOnlyHint: true, destructiveHint: false };
const additive = { readOnlyHint: false, destructiveHint: false, idempotentHint: true };
const destructive = { readOnlyHint: false, destructiveHint: true, idempotentHint: true };

export function createLibraryServer(): McpServer {
  const server = new McpServer(
    { name: 'serapeum-library', title: 'Serapeum', version: '1.0.0' },
    { instructions: INSTRUCTIONS }
  );

  server.registerTool(
    'search_catalog',
    {
      title: 'Search the catalogue',
      description:
        'Finds films and series (`media`), books or games by title, and says which are already in the library.',
      inputSchema: { category: z.enum(SEARCH_CATEGORIES), query: z.string(), page, language },
      annotations: { ...readOnly, openWorldHint: true },
    },
    (input) => answer('search_catalog', () => searchCatalogue(input))
  );

  server.registerTool(
    'list_library',
    {
      title: 'List the library',
      description: `Lists what is in the library, ${PAGE_SIZE} items a page, with the total. Filters combine.`,
      inputSchema: {
        types: z.array(z.enum(MEDIA_TYPES)).optional().describe('Leave out for all'),
        text: z.string().optional().describe('Text in the title'),
        consumed: z.boolean().optional().describe('false lists what is still pending'),
        rated: z.boolean().optional(),
        order: z.enum(LIST_ORDERS).optional().describe('newest by default'),
        page,
      },
      annotations: { ...readOnly, openWorldHint: false },
    },
    (input) => answer('list_library', () => listLibrary(input))
  );

  server.registerTool(
    'get_item',
    {
      title: 'Read an item',
      description: 'Reads one library item in full, with its review and catalogue details.',
      inputSchema: item,
      annotations: { ...readOnly, openWorldHint: false },
    },
    (input) => answer('get_item', () => getItem(input))
  );

  server.registerTool(
    'save_item',
    {
      title: 'Add to the library',
      description:
        'Adds a title, pending unless a rating or consumed says otherwise. If it is already there nothing changes and created is false: use update_item then.',
      inputSchema: {
        ...item,
        rating: rating.optional(),
        consumed: z.boolean().optional().describe('Already watched, read or played'),
        language,
      },
      annotations: { ...additive, openWorldHint: true },
    },
    ({ type, id, rating, consumed, language }) =>
      answer('save_item', async () => {
        const saved = await saveItem({ type, id, rating, consumed, language });
        return { created: saved.created, item: brief(saved.item) };
      })
  );

  server.registerTool(
    'update_item',
    {
      title: 'Rate or mark an item',
      description:
        'Changes the rating, the consumed mark or both. Rating an item marks it as consumed. A null rating clears it.',
      inputSchema: {
        ...item,
        rating: rating.nullable().optional(),
        consumed: z.boolean().optional(),
      },
      annotations: { ...destructive, openWorldHint: false },
    },
    (input) => answer('update_item', async () => brief(await updateItem(input)))
  );

  server.registerTool(
    'save_review',
    {
      title: 'Save a review',
      description: `Saves the owner’s review of an item, up to ${REVIEW_MAX_LENGTH} characters. Refused when there is one already, unless replace is true. Blank text with replace clears it.`,
      inputSchema: { ...item, text: z.string(), replace: z.boolean().optional() },
      annotations: { ...destructive, openWorldHint: false },
    },
    (input) =>
      answer('save_review', async () => {
        const saved = await saveReview(input);
        return { previousReview: saved.previousReview, item: brief(saved.item) };
      })
  );

  server.registerTool(
    'remove_item',
    {
      title: 'Remove from the library',
      description:
        'Removes an item for good and returns it. One that is rated, reviewed or consumed needs confirm.',
      inputSchema: { ...item, confirm: z.boolean().optional() },
      annotations: { ...destructive, openWorldHint: false },
    },
    (input) => answer('remove_item', async () => ({ removed: await removeItem(input) }))
  );

  return server;
}
