# Tasks

## 1. Storage

- [x] 1.1 Add the `library_items` migration with its constraints, `updated_at` trigger, row-level security and grants. Verify on a local Supabase: it applies from scratch, `service_role` can read and write, `anon` and `authenticated` are denied, and a repeated save through PostgREST keeps one row and answers without error, and a rating of 0.5 and an unknown type are rejected.
- [x] 1.2 Add the Supabase local configuration and an opt-in script that starts that local database and runs those checks, and document it in `CLAUDE.md`. Verify the documented command passes and never reads the real project's variables.

## 2. Catalogue without AI configuration

- [x] 2.1 Move the search fetchers, the TMDB detail fetch and their mappers to modules that do not import `src/lib/ai.ts`. Verify existing tests pass without edits and a test imports the modules with no AI variables set.
- [x] 2.2 Add IGDB and Google Books lookups by id. Verify with tests for found, not found, source failure and malformed ids.
- [x] 2.3 Add score normalisation. Verify with tests for each source, rounding, zero, missing, and a game with two scores.

## 3. Library module

- [x] 3.1 Add the storage client over REST, which reports failures instead of hiding them. Verify with tests for success, rejection, timeout and missing configuration.
- [x] 3.2 Add catalogue search, list and read. Verify with tests for every scenario of "Search the catalogue", "List the library" and "Order of the list", and run the listing ones against the local database too.
- [x] 3.3 Add save. Verify with tests for "Save from the catalogue" and "Saving again changes nothing", including simultaneous saves.
- [x] 3.4 Add rating, consumed mark and review. Verify with tests for their scenarios, including the contradictory request, a missing item and a conflicting change.
- [x] 3.5 Add removal. Verify with tests for its four scenarios.

## 4. MCP server

- [x] 4.1 Add the MCP SDK. Verify `npm run check:lockfile`, `typecheck` and `build` pass.
- [x] 4.2 Add the key check and its limiter. Verify with HTTP tests for a missing, wrong, URL-borne and valid key, an app session, no key or a malformed hash configured, and 429 for each of the two counters.
- [x] 4.3 Add the seven tools and mount `/mcp`. Verify with HTTP tests that list the tools with their annotations, run each one, and cover both failure scenarios and the 405 answers.
- [x] 4.4 Verify with a test that neither the key, a catalogue credential nor a review's text reaches logs or telemetry when a call fails.
- [x] 4.5 Document `/mcp` in the OpenAPI generator, `.env.example` and the README, including how to create the key and add the connector. Verify `npm run check:openapi` passes and the documented key command produces a working pair.

## 5. Import and export

- [x] 5.1 Ignore CSV files and library exports in `.gitignore`. Verify with `git check-ignore`.
- [x] 5.2 Add the IMDb import with its CSV parser and invented sample files. Verify with tests for every `imdb-import` scenario, and document how to run it.
- [x] 5.3 Add the export. Verify with tests for every `library-export` scenario, and document how to run it and how to restore from it.

## 6. Whole

- [x] 6.1 Against the local database, connect an MCP client to `/mcp` and search, save, rate, review, list and remove one title of each type. Then export, restore into an empty database as documented and export again. Verify the stored rows and both exports match.
- [x] 6.2 Run every CI gate locally: `typecheck`, `lint`, `test:run`, `test:e2e:flow-input`, `build`, `format:check`, `check:lockfile`, `check:openapi`. Verify each exits 0 with coverage thresholds unchanged.
- [x] 6.3 Update `ARCHITECTURE.md` with the library and `/mcp`, and remove the outdated Linear section from `CLAUDE.md`. Verify both match the code.

## Workflow follow-up

- Archive the change once the owner has reviewed the implementation, before merging.
- Deploying, creating the production table and importing the real data happen after merge, on the owner's word.
