import { ai, z } from '../lib/ai.js';
import { fetchMovieDetail, fetchTvDetail } from '../catalogue/media-detail.js';
import { MovieDetailSchema, TvDetailSchema } from '../schemas/media-detail-schemas.js';

const detailInputSchema = {
  id: z.number().int().positive(),
  language: z.string().optional().default('en'),
  region: z
    .string()
    .optional()
    .default('US')
    .describe('ISO 3166-1 country code (e.g. US, ES, MX). Filters watch providers to this region.'),
};

export const getMovieDetailTool = ai.defineTool(
  {
    name: 'getMovieDetailTool',
    description:
      'Fetch full details for a movie from TMDB, including cast, trailers, and watch providers.',
    inputSchema: z.object(detailInputSchema),
    outputSchema: MovieDetailSchema,
  },
  (input) => fetchMovieDetail(input)
);

export const getTvDetailTool = ai.defineTool(
  {
    name: 'getTvDetailTool',
    description:
      'Fetch full details for a TV show from TMDB, including cast, trailers, seasons, and watch providers.',
    inputSchema: z.object(detailInputSchema),
    outputSchema: TvDetailSchema,
  },
  (input) => fetchTvDetail(input)
);
