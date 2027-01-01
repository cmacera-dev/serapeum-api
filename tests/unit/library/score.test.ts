import { describe, expect, it } from 'vitest';
import { googleBooksScore, igdbScore, tmdbScore } from '../../../src/library/score.js';

describe('catalogue scores', () => {
  it('brings every source to one decimal from 0 to 10', () => {
    expect(tmdbScore(8.438)).toBe(8.4);
    expect(igdbScore(87.3, undefined)).toBe(8.7);
    expect(googleBooksScore(4.5)).toBe(9);
    expect(googleBooksScore(5)).toBe(10);
  });

  it('prefers the community score of a game to the critics’', () => {
    expect(igdbScore(87.3, 60)).toBe(8.7);
    expect(igdbScore(0, 60)).toBe(6);
  });

  it('gives none when nobody has voted', () => {
    expect(tmdbScore(0)).toBeNull();
    expect(tmdbScore(undefined)).toBeNull();
    expect(igdbScore(undefined, undefined)).toBeNull();
    expect(googleBooksScore(0)).toBeNull();
  });
});
