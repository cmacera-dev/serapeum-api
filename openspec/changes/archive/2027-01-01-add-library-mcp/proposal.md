# Proposal

Issue: cmacera-dev/serapeum-api#439

## Why

The library lived only inside the Flutter app, which is being retired. The owner wants to manage it by talking to Claude ("I watched this, rate it 8.5, let's write the review") and later from a native Swift app, so the library and its rules need a home both can share.

## What Changes

- Add library storage in Supabase that only this API can reach.
- Add library actions: search the catalogue, list, read, save, rate, mark as consumed, review and remove.
- Add a remote MCP server at `/mcp` that exposes those actions to Claude, protected by a key only the owner holds.
- Normalise catalogue scores to 0–10 with one decimal when an item enters the library, so games and books compare with the owner's rating.
- Add a local command that imports the owner's IMDb ratings and watchlist.
- Add a local command that exports the whole library to a JSON file.

No existing endpoint changes its behaviour or its contract.

### Product rules from the Flutter client

The Flutter repo has no spec files. Its decisions are in its issues and code.

**Reused as they are**

- Types `movie`, `tv`, `book`, `game`, and identity by catalogue id and type.
- The owner's rating from 1 to 10 with one decimal.
- Rating marks as consumed; clearing the rating keeps the mark.
- Consumed is yes or no. One review per item, trimmed, empty means none.
- Saving twice does not duplicate.
- Filters for all, films and series, books, and games; the same five sort orders.

**Changed, and why**

- Notes and ratings leave the device. The Flutter rule was local-only unless the owner consents; managing the library through Claude is that decision.
- The removal confirmation becomes a rule of the API, because Claude has no dialog to show.
- Replacing an existing review must be explicit. In the app the owner saw the old text while editing; through Claude they may not.
- The "2010 · ★ 8.4" subtitle is no longer stored. Year and score are stored apart and each client formats them. Searching the library therefore matches the title only; in the app, typing a year also matched.

**Added**

- Filters by consumed and by rated, and a sort by the owner's own rating. serapeum-app#103 left the consumed filter out of its scope; "what do I have pending?" needs it.

**Where the Flutter decisions and code disagree**

| Subject | Decision | Code | This change |
| --- | --- | --- | --- |
| Lowest rating | 1 (serapeum-app#97) | slider allows 0.1 | 1 |
| Score scale | normalised to 0–10 (owner) | raw: films 0–10, games 0–100, books 0–5. Only the Oracle's title matching in this API normalises | 0–10 for every library item |

The second row was visible in the app: the badge comparing the owner's rating with the catalogue score, and the "best rated" sort, mixed scales.

### Out of scope

- HTTP routes and sign-in for the Swift app.
- Moving the Oracle to another model provider, or exposing it through MCP.
- Changing the scores existing endpoints return.
- Viewing dates, rewatches, in-progress states, or items that are in no catalogue. The Flutter app had none of them.
- Media-server integrations.
- Deleting the old app's data or cloud backups.

## Capabilities

### New Capabilities

- `library`: what a library item is and the rules for saving, rating, reviewing, listing and removing it.
- `library-mcp`: how Claude reaches the library, and who may.
- `imdb-import`: bringing IMDb ratings and watchlist into the library.
- `library-export`: getting the whole library out as a file.

### Modified Capabilities

None. This is the first OpenSpec change in the repository.

## Impact

- **Database:** one new table. Existing tables are untouched.
- **API:** new route `/mcp`, added to the OpenAPI document. Changing the generator on `main` triggers the existing sync job, which will open a pull request in the retired Flutter repo.
- **Code:** a new library module; the catalogue fetchers gain lookups by id.
- **Dependencies:** the MCP TypeScript SDK and a CSV parser.
- **Configuration:** a key hash for `/mcp` and an optional language for saved titles.
