import { mergeConfig } from 'vitest/config';
import base from './vitest.config.js';

/** `npm run test:db`: what only a real database can show. Not part of CI. */
const config = mergeConfig(base, {
  test: { testTimeout: 30_000, coverage: { enabled: false } },
});
config.test.include = ['tests/db/**/*.test.ts'];
config.test.exclude = ['node_modules', 'dist'];

export default config;
