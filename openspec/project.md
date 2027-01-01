# Serapeum API: project constitution

Read before writing any OpenSpec artifact. How the code works is in `CLAUDE.md` and `ARCHITECTURE.md`; this file holds what the product is and what may not be broken.

## What it is

A personal library of films, series, books and games, with an AI assistant that recommends titles (the Oracle). One owner uses it. The code is public so others can fork it.

- **API (this repo):** catalogue search, the Oracle, the library and its rules.
- **Client:** a native Swift app in its own repo, not started yet. The Flutter app is retired and serves as the record of product decisions.
- **Claude:** the owner manages the library by talking to Claude through a remote MCP server.

## Product rules inherited from the Flutter client

| Rule | Decided in |
| --- | --- |
| Types are `movie`, `tv`, `book`, `game`; an item is identified by its catalogue id and type | app code |
| The owner's rating goes from 1 to 10 with one decimal | serapeum-app#97 |
| Rating an item marks it as consumed; clearing the rating does not undo that | serapeum-app#103 |
| Consumed is yes or no, worded watched, read or played by type | serapeum-app#103 |
| One free-text review per item, trimmed; empty means none | app code |
| Removing an item that holds a rating, a review or the consumed mark needs confirmation | serapeum-app#101, #103 |
| Saving the same item twice does not duplicate it | serapeum-app#115 |

## Workflow

- Work starts from a GitHub issue in the org project "Serapeum", on a branch linked to it.
- Any code change goes through an OpenSpec change. Its artifacts and implementation travel in one pull request, archived before merge.
- The owner approves the proposal before implementation starts.
- Deployments happen from version tags, after merge, on the owner's word.

## Hard rules

- Existing endpoints keep their contract unless a change says otherwise.
- Only this API reads or writes the library tables.
- The library never depends on an AI provider answering.
- Coverage thresholds and CI gates are not lowered to make a change pass.
