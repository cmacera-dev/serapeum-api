/**
 * The part of PostgREST that `src/library/store.ts` relies on, in memory.
 *
 * It is only as good as its likeness to the real thing, so the scenarios that run against it
 * also run against a real database: see `libraryScenarios.ts` and `npm run test:db`.
 */
import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

type Row = Record<string, unknown>;

export interface Database {
  /** Inserts rows directly, filling in whatever is left out. */
  seed: (...rows: Row[]) => Promise<void>;
  rows: () => Promise<Row[]>;
  clear: () => Promise<void>;
}

export interface FakeDatabase extends Database {
  /** Answers every request with this instead, until set back to null. */
  failWith: (answer: { status: number; body: unknown } | null) => void;
  /** Runs once, right before the next request of that method. */
  before: (method: string, action: (rows: Row[]) => void) => void;
  url: string;
  close: () => Promise<void>;
}

const CONTROL = new Set(['select', 'order', 'limit', 'offset', 'on_conflict']);

function matches(row: Row, column: string, filter: string): boolean {
  const value = row[column];
  if (filter === 'is.null') return value === null;
  if (filter === 'not.is.null') return value !== null;
  const [, operator, operand] = /^(\w+)\.([\s\S]*)$/.exec(filter) ?? [];
  if (operator === undefined || operand === undefined) throw new Error(`Bad filter ${filter}`);
  switch (operator) {
    case 'eq':
      return String(value) === operand;
    case 'gt':
      return String(value) > operand;
    case 'is':
      return String(value) === operand;
    case 'in':
      return operand
        .slice(1, -1)
        .split(',')
        .map((item) => item.replace(/^"|"$/g, ''))
        .includes(String(value));
    case 'imatch':
      // The library escapes everything, so its patterns always stand for literal text.
      return String(value).toLowerCase().includes(operand.replace(/\\(.)/gs, '$1').toLowerCase());
    default:
      throw new Error(`The fake database has no operator ${operator}`);
  }
}

function sort(rows: Row[], order: string): Row[] {
  const keys = order.split(',').map((key) => key.split('.'));
  return [...rows].sort((a, b) => {
    for (const [column = '', direction] of keys) {
      const [x, y] = [a[column], b[column]] as [string | number | null, string | number | null];
      if (x === y) continue;
      if (x === null) return 1;
      if (y === null) return -1;
      return x < y === (direction !== 'desc') ? -1 : 1;
    }
    return 0;
  });
}

export async function startFakeDatabase(): Promise<FakeDatabase> {
  let rows: Row[] = [];
  let failure: { status: number; body: unknown } | null = null;
  let hook: { method: string; action: (rows: Row[]) => void } | null = null;
  let clock = Date.parse('2026-01-01T00:00:00.000Z');
  const now = (): string => new Date((clock += 1000)).toISOString();

  const complete = (row: Row): Row => ({
    id: randomUUID(),
    title: 'Untitled',
    year: null,
    image_url: null,
    backdrop_url: null,
    catalogue_score: null,
    details: {},
    user_rating: null,
    user_note: null,
    is_consumed: false,
    added_at: now(),
    updated_at: now(),
    ...row,
    title_sort: String(row['title'] ?? 'Untitled').toLowerCase(),
  });

  const server: Server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk: Buffer) => (body += chunk.toString()));
    req.on('end', () => {
      if (hook !== null && hook.method === req.method) {
        const { action } = hook;
        hook = null;
        action(rows);
      }
      const answer = (status: number, value: unknown, headers = {}): void => {
        res.writeHead(status, { 'content-type': 'application/json', ...headers });
        res.end(JSON.stringify(value));
      };
      if (failure !== null) return answer(failure.status, failure.body);

      const query = new URL(req.url ?? '', 'http://fake').searchParams;
      const filters = [...query].filter(([name]) => !CONTROL.has(name));
      const found = rows.filter((row) => filters.every(([name, f]) => matches(row, name, f)));
      const columns = query.get('select')?.split(',') ?? [];
      const project = (row: Row): Row =>
        Object.fromEntries(columns.map((column) => [column, row[column]]));

      if (req.method === 'POST') {
        const row = JSON.parse(body) as Row;
        const taken = rows.some(
          (r) => r['media_type'] === row['media_type'] && r['external_id'] === row['external_id']
        );
        if (taken) return answer(200, []);
        const stored = complete(row);
        rows.push(stored);
        return answer(201, [project(stored)]);
      }
      if (req.method === 'PATCH') {
        for (const row of found) Object.assign(row, JSON.parse(body), { updated_at: now() });
        return answer(200, found.map(project));
      }
      if (req.method === 'DELETE') {
        rows = rows.filter((row) => !found.includes(row));
        return answer(200, found.map(project));
      }

      const sorted = sort(found, query.get('order') ?? 'id');
      const offset = Number(query.get('offset') ?? 0);
      if (offset > 0 && offset >= sorted.length && req.headers['prefer'] === 'count=exact') {
        return answer(416, { code: 'PGRST103' }, { 'content-range': `*/${sorted.length}` });
      }
      const page = sorted.slice(offset, offset + Number(query.get('limit') ?? 1000));
      const range = page.length === 0 ? '*' : `${offset}-${offset + page.length - 1}`;
      return answer(200, page.map(project), { 'content-range': `${range}/${sorted.length}` });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    seed: async (...added) => void rows.push(...added.map(complete)),
    rows: async () => rows,
    clear: async () => {
      rows = [];
      failure = null;
      hook = null;
    },
    failWith: (answer) => (failure = answer),
    before: (method, action) => (hook = { method, action }),
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}
