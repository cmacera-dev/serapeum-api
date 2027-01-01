# Design

## Context

See proposal.md for the motivation and the product rules.

- `src/app.ts` mounts nine Genkit flows, all behind a Supabase session. Its import chain reaches `src/lib/ai.ts`, which throws at start-up without provider variables. The server therefore still needs a provider configured to boot, even though library actions never call it.
- `fetchMediaResults`, `fetchGameResults` and `fetchBookResults` are plain functions inside files that also define Genkit tools. TMDB detail by id is written inside a tool. IGDB and Google Books have no lookup by id.
- `src/lib/queryCache.ts` talks to Supabase over REST with `fetch` and the service key, and hides errors because a cache may. The library may not.
- The API runs on Vercel functions, so no request can rely on memory from an earlier one.

## Goals / Non-Goals

**Goals:**

- One module owns the rules. MCP is a thin adapter now, and the Swift app's HTTP routes will be another later.
- The library module can be imported and tested without `src/lib/ai.ts`, so without AI variables.

**Non-Goals:**

- Multiple users. There is no `user_id`: the table belongs to the deployment's owner.
- Making the server boot without an AI provider.

## Decisions

### Normalisation lives in the API, at the library boundary

`src/library/score.ts` turns each source's score into 0–10: TMDB ×1, IGDB ÷10, Google Books ×2, rounded to one decimal, with 0 and missing becoming `null`. For games it prefers the community score, as the app did. Search results and saved items both pass through it.

- *In each client:* rejected. The Flutter app never did it, and Claude would compare 87 with 8.5.
- *In the existing endpoints:* rejected here. Their contract says raw scores and a released client reads them. The Swift app will take scores from the library surface.
- *Reusing the scale in `findBestMatch`:* rejected. It prefers the critics' score and feeds the Oracle's ranking, so touching it would change results.

### One table

```sql
library_items (
  id uuid primary key default gen_random_uuid(),
  media_type text not null check (media_type in ('movie','tv','book','game')),
  external_id text not null,
  title text not null,
  title_sort text generated always as (lower(title)) stored,
  year smallint,
  image_url text,
  backdrop_url text,
  catalogue_score numeric(3,1) check (catalogue_score between 0 and 10),
  details jsonb not null,
  user_rating numeric(3,1) check (user_rating between 1 and 10),
  user_note text,
  is_consumed boolean not null default false,
  added_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (media_type, external_id)
)
```

This is the Flutter `LibraryItem` without its subtitle. `details` holds the catalogue record as fetched and only `get_item` returns it. `numeric(3,1)` would round 8.55 silently, so decimals are checked before writing.

The earlier draft had separate tables for viewings and history. They are dropped: the product has one consumed mark, and explicit replace, confirmed removal and the export cover mistakes. Viewing dates can be added later without rewriting this table.

Row-level security is on with no policies, everything is revoked from `anon` and `authenticated`, and `service_role` gets explicit `select, insert, update, delete`, since Supabase no longer grants new tables to the Data API by itself. No index beyond the unique one: a personal library is a few thousand rows.

### Writes are single conditional statements

Each change is one REST write, so none can be half applied, and its guard travels in the filter:

- Save: upsert with `on_conflict=media_type,external_id`, `resolution=ignore-duplicates` and `return=representation`. The conflict target is explicit because the default is the primary key, which is random here. No row returned means it existed, and it is read.
- First review: update where `user_note is null`.
- Unconfirmed removal: delete where there is no rating, note or consumed mark.
- Explicit replace or confirmed removal: read first, then filter on that `updated_at`, so the previous text returned is always the one that was lost.
- Import completion: update rating and consumed mark together where `user_rating is null`.

A guarded write that touches no row does not say why. The item is then read to tell "not found", "refused, and here is what it holds" and "conflict" apart.

`updated_at` is set by a database trigger. *Database functions* were considered and are unnecessary with one table. *`supabase-js`* was rejected: the repo already uses REST with `fetch`.

### Catalogue lookups by id

The existing fetchers and mappers move to modules that do not import `src/lib/ai.ts` (they keep the shared retry helper, which uses Genkit's error class); the tools re-export and call them, with their behaviour and tests unchanged. IGDB and Google Books gain a fetch by id using the same mappers. The TMDB detail fetch is extracted from its tool.

Library search takes the same three categories and keeps the same quality filters as the app's "+" button. TMDB is searched for films and series at once, so splitting them by type would leave short pages and wrong totals; results carry their type and a "more pages" flag instead of a total. Lookup by id does not apply them, so an IMDb title without a poster still imports.

Titles are fetched in the language the caller gives, else `LIBRARY_LANGUAGE`, else `en`.

Ids are checked before any call, since they end up in upstream paths and queries: digits without leading zeros for films, series and games, and `[A-Za-z0-9_-]+` for books. The id stored is the one the catalogue returns.

### Listing

- Text is matched on the title with a case-insensitive regular expression whose special characters are escaped. `ilike` was rejected because PostgREST reads `*` as a wildcard with no way to escape it.
- A generated lower-case title column serves the title order.
- Every order puts missing values last and ends with `id`, so pages are stable.
- An offset past the end, which PostgREST reports as 416, becomes an empty page.

### Seven tools

| Tool | Input | Read-only | May lose data |
| --- | --- | --- | --- |
| `search_catalog` | category, query, page, language | yes | no |
| `list_library` | types, text, consumed, rated, order, page | yes | no |
| `get_item` | type, id | yes | no |
| `save_item` | type, id, rating?, consumed?, language? | no | no |
| `update_item` | type, id, rating (or null to clear)?, consumed? | no | yes |
| `save_review` | type, id, text, replace? | no | yes |
| `remove_item` | type, id, confirm? | no | yes |

Clearing a review is `save_review` with blank text and `replace`. Annotations are hints for the client; the API enforces its rules regardless.

### MCP transport

`@modelcontextprotocol/sdk` 1.x, which accepts the repo's Zod 3; the 2.x server package needs Zod 4. It runs stateless with JSON responses: a new server and transport for each request, which fits Vercel. `GET` and `DELETE` are registered one by one and answer 405. `/mcp` is documented in OpenAPI because the route check has no exceptions.

### Access with a fixed key

Claude's custom connectors accept a fixed request header. The owner keeps a random 256-bit key in Claude; the server stores only its SHA-256 in `MCP_API_KEY_SHA256` and compares in constant time against `x-api-key`. A fast hash is enough because the key is random, not a password.

A hash that is not 64 hexadecimal characters counts as not configured.

Order: the key, then the handler. The route is mounted ahead of the existing per-address limiter, since behind it wrong keys from a shared address would use up the owner's requests. Rejected keys are counted by address. Accepted requests are counted in one bucket of their own, because Claude's addresses are shared with other people's connectors. As with the existing limiters, counts live in each instance's memory: they slow abuse down and are not an exact quota. The 256-bit key is what keeps others out.

*OAuth* was rejected for now: it means running an authorisation flow for one person. Replacing the key means changing one variable and the connector.

### Import and export are local commands

They run on the owner's machine with `tsx`, like the repo's other scripts, and use the library module directly. No endpoint accepts uploads. Their logic lives under `src`, which is what type checking, lint and coverage reach; the scripts only read arguments.

IMDb columns are found by header name. Each id is resolved through TMDB's lookup by IMDb id, then saved through the library with a date, or completed as described above if it exists. Setting `added_at` is available to the import only, not to MCP. Requests are throttled and retried.

The export pages by `id`, writes a temporary file beside the destination and renames it when complete.

## Risks / Trade-offs

- [Whoever holds the key can read and delete the library] → only its hash is on the server, it is never logged, attempts are limited, and it can be replaced at once.
- [Claude acts on the wrong title] → results carry year and type, saving takes an id rather than a name, and losing data needs an explicit argument. Claude itself supplies that argument, so the client's own approval prompt remains the last check.
- [No automatic database backups on Supabase's free plan] → the export is the backup. It must be run by hand, and the documented restore is tested as a round trip.
- [A free Supabase project pauses after a week idle] → the existing `/health` cron already prevents it. If it happened, it would show up as an error, never as an empty library.
- [Reviews pass through Claude and are stored in Supabase] → stated in the proposal as a changed rule for the owner to approve.
- [Upstream errors carry credentials] → every logged error goes through the existing `errorSummary`.
- [Moving fetchers could alter the Oracle] → existing tests must pass unmodified before anything new uses the moved code.
- [The OpenAPI change opens a pull request in the Flutter repo] → harmless; close it.

## Migration Plan

After merge, each step on the owner's word: apply the migration, set the two variables, release a version tag, add the connector in Claude, then preview and apply the import. Rolling back means removing the key variable, which closes `/mcp`; the table can stay.
