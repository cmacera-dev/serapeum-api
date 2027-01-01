import { ai, z } from '../lib/ai.js';
import { MAX_RESULTS_PER_SOURCE } from '../lib/constants.js';
import { fetchMediaResults } from '../catalogue/media.js';
import { MediaSearchResultSchema } from '../schemas/media-schemas.js';

export { fetchMediaResults };

export const searchMediaTool = ai.defineTool(
  {
    name: 'searchMediaTool',
    description:
      'Search for movies and TV shows using The Movie Database (TMDB) API. Returns clean, structured data for UI consumption.',
    inputSchema: z.object({
      query: z.string().min(1, 'Search query cannot be empty'),
      language: z.string().optional().default('en'),
    }),
    outputSchema: z.array(MediaSearchResultSchema),
  },
  async (input) => {
    const paginated = await fetchMediaResults({ ...input, page: 1 });
    return paginated.results.slice(0, MAX_RESULTS_PER_SOURCE);
  }
);
