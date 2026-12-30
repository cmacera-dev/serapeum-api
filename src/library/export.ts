import { randomUUID } from 'node:crypto';
import { existsSync, realpathSync } from 'node:fs';
import { rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve, isAbsolute } from 'node:path';
import { readAllRows, ROW_COLUMNS, type LibraryRow } from './store.js';

/** Raise it when a change to the file would break the documented restore. */
const FORMAT_VERSION = 1;

/** Resolves a destination through symbolic links, refusing the ones that must not be written. */
function checkDestination(destination: string, repository: string): string {
  const path = resolve(destination);
  const folder = dirname(path);
  if (!existsSync(folder)) throw new Error(`The folder ${folder} does not exist.`);

  const target = join(realpathSync.native(folder), basename(path));
  const fromRepository = relative(realpathSync.native(repository), target);
  if (!fromRepository.startsWith('..') && !isAbsolute(fromRepository)) {
    throw new Error(
      'The export holds your reviews and this repository is public. Choose a folder outside it.'
    );
  }
  if (existsSync(target)) throw new Error(`${target} already exists. Choose another name.`);
  return target;
}

/** Writes the whole library to a new JSON file and returns how many items it holds. */
export async function exportLibrary(
  destination: string,
  repository: string
): Promise<{ path: string; count: number }> {
  const path = checkDestination(destination, repository);

  const items: LibraryRow[] = [];
  for await (const row of readAllRows(ROW_COLUMNS)) items.push(row);

  const contents = {
    format: 'serapeum-library',
    version: FORMAT_VERSION,
    exportedAt: new Date().toISOString(),
    count: items.length,
    items,
  };

  // Written whole under another name first, so that an interrupted export never looks like one.
  const partial = `${path}.${randomUUID()}.partial`;
  try {
    await writeFile(partial, `${JSON.stringify(contents, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
    if (existsSync(path)) throw new Error(`${path} already exists. Choose another name.`);
    await rename(partial, path);
  } finally {
    await rm(partial, { force: true });
  }
  return { path, count: items.length };
}
