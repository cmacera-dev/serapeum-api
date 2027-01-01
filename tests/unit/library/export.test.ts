import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { exportLibrary } from '../../../src/library/export.js';
import { startFakeDatabase, type FakeDatabase } from '../../library/fakeDatabase.js';

let database: FakeDatabase;
let root: string;
let folder: string;
let repository: string;

beforeAll(async () => {
  database = await startFakeDatabase();
});
afterAll(() => database.close());
beforeEach(async () => {
  await database.clear();
  vi.stubEnv('SUPABASE_URL', database.url);
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'key');
  root = mkdtempSync(join(tmpdir(), 'serapeum-export-'));
  folder = join(root, 'backups');
  repository = join(root, 'repository');
  mkdirSync(folder);
  mkdirSync(join(repository, 'docs'), { recursive: true });
});
afterEach(() => {
  rmSync(root, { recursive: true });
  vi.unstubAllEnvs();
});

describe('exportLibrary', () => {
  it('writes every field of every item of a large library, readable only by its owner', async () => {
    const rows = Array.from({ length: 2500 }, (_, i) => ({
      media_type: 'movie',
      external_id: String(i + 1),
      user_note: 'Mine.',
    }));
    await database.seed(...rows);
    const { path, count } = await exportLibrary(join(folder, 'library.json'), repository);
    expect(count).toBe(2500);

    const file = JSON.parse(readFileSync(path, 'utf-8'));
    expect(file).toMatchObject({ format: 'serapeum-library', version: 1, count: 2500 });
    expect(new Set(file.items.map((item: { external_id: string }) => item.external_id)).size).toBe(
      2500
    );
    const first = (await database.rows()).find((row) => row['id'] === file.items[0].id);
    // The database derives this one and refuses to be given it.
    delete first?.['title_sort'];
    expect(file.items[0]).toEqual(first);
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(readdirSync(folder)).toEqual(['library.json']);
  });

  it('writes an empty list for an empty library', async () => {
    const { path } = await exportLibrary(join(folder, 'library.json'), repository);
    expect(JSON.parse(readFileSync(path, 'utf-8'))).toMatchObject({ count: 0, items: [] });
  });

  it('leaves nothing behind when the database fails', async () => {
    database.failWith({ status: 500, body: {} });
    await expect(exportLibrary(join(folder, 'library.json'), repository)).rejects.toThrow();
    expect(readdirSync(folder)).toEqual([]);
  });

  it('does not overwrite a file', async () => {
    const path = join(folder, 'library.json');
    writeFileSync(path, 'mine');
    await expect(exportLibrary(path, repository)).rejects.toThrow('already exists');
    expect(readFileSync(path, 'utf-8')).toBe('mine');
  });

  it('refuses a destination inside the repository, even through a link', async () => {
    symlinkSync(join(repository, 'docs'), join(folder, 'link'));
    for (const path of [join(repository, 'a.json'), join(folder, 'link', 'a.json')]) {
      await expect(exportLibrary(path, repository)).rejects.toThrow('outside it');
    }
    expect(readdirSync(join(repository, 'docs'))).toEqual([]);
  });

  it('says when the folder does not exist', async () => {
    const path = join(folder, 'nowhere', 'a.json');
    await expect(exportLibrary(path, repository)).rejects.toThrow('does not exist');
  });
});
