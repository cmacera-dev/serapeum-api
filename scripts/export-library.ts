/**
 * Writes the whole library to a new JSON file. See docs/library.md.
 *
 *   npm run library:export -- <file>
 */

import 'dotenv/config';
import { fileURLToPath } from 'node:url';
import { summarizeError } from '../src/lib/errorSummary.js';
import { exportLibrary } from '../src/library/export.js';

async function main(): Promise<void> {
  const destination = process.argv[2];
  if (destination === undefined) throw new Error('Pass the file to write.');

  const repository = fileURLToPath(new URL('..', import.meta.url));
  const { path, count } = await exportLibrary(destination, repository);
  console.log(`✅ ${count} items written to ${path}`);
}

main().catch((error: unknown) => {
  console.error(`✖ ${summarizeError(error)}`);
  process.exitCode = 1;
});
