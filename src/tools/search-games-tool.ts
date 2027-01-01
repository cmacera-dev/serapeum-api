import { ai, z } from '../lib/ai.js';
import { MAX_RESULTS_PER_SOURCE } from '../lib/constants.js';
import { fetchGameResults } from '../catalogue/games.js';
import { GameSearchResultSchema } from '../schemas/game-schemas.js';

export { fetchGameResults };

export const searchGamesTool = ai.defineTool(
  {
    name: 'searchGamesTool',
    description:
      'Search for video games using the IGDB (Internet Game Database) API. Returns detailed game information including title, platforms, genres, developers, and ratings.',
    inputSchema: z.object({
      query: z.string().min(1, 'Search query cannot be empty'),
      // Note: IGDB API does not support language filtering in search queries
      // This parameter is accepted for consistency across search tools but is not used
      language: z.string().optional().default('en'),
    }),
    outputSchema: z.array(GameSearchResultSchema),
  },
  async (input) => {
    const paginated = await fetchGameResults({ ...input, page: 1 });
    return paginated.results.slice(0, MAX_RESULTS_PER_SOURCE);
  }
);
