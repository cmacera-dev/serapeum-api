import { ai, z } from '../lib/ai.js';
import { MAX_RESULTS_PER_SOURCE } from '../lib/constants.js';
import { fetchBookResults } from '../catalogue/books.js';
import { BookSearchResultSchema } from '../schemas/book-schemas.js';

export { fetchBookResults };

/**
 * Genkit Tool: Search for books using Google Books API
 */
export const searchBooksTool = ai.defineTool(
  {
    name: 'searchBooksTool',
    description:
      'Search for books using the Google Books API. Returns detailed book information including title, authors, publisher, ISBN, description, and cover images.',
    inputSchema: z.object({
      query: z.string().min(1, 'Search query cannot be empty'),
      language: z
        .string()
        .regex(/^[a-z]{2}$/, 'Language must be a 2-letter ISO 639-1 code (lowercase)')
        .optional()
        .default('en'),
    }),
    outputSchema: z.array(BookSearchResultSchema),
  },
  async (input) => {
    const paginated = await fetchBookResults({ ...input, page: 1 });
    return paginated.results.slice(0, MAX_RESULTS_PER_SOURCE);
  }
);
