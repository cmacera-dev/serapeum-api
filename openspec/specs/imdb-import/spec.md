# imdb-import Specification

## Purpose

Brings the owner's IMDb ratings and watchlist into the library once, without overwriting what the library already holds.

## Requirements

### Requirement: Preview before writing
The import SHALL only show what it would do unless told to apply it, and SHALL name the database it would write to.

#### Scenario: Default run
- **WHEN** the import runs without the instruction to apply
- **THEN** it reports what would be created, completed and skipped, and writes nothing

### Requirement: Ratings
The import SHALL save each rated film or series with its IMDb rating, marked as consumed, and with the date it was rated as its date in the library.

#### Scenario: Rated film
- **WHEN** a film rated 8 on 2021-03-04 is imported
- **THEN** it is in the library rated 8, consumed and dated 2021-03-04

### Requirement: Watchlist
The import SHALL save each film or series on the watchlist as not consumed, with the date it was added to the list.

#### Scenario: In both files
- **WHEN** a film is in the ratings and in the watchlist
- **THEN** it is saved once, rated and consumed

### Requirement: Existing data wins
The import SHALL change an existing item only when it has no rating and IMDb has one, setting that rating and the consumed mark. It SHALL leave every other field, and every rated item, as they are.

#### Scenario: Pending item with an IMDb rating
- **WHEN** an unrated item, not consumed, is rated 7 in IMDb
- **THEN** it becomes rated 7 and consumed, and keeps its review and its date

#### Scenario: Rated but not marked
- **WHEN** an item rated 9 and marked as not consumed is also rated in IMDb
- **THEN** it does not change

#### Scenario: Different rating
- **WHEN** a film rated 9 in the library is rated 7 in IMDb
- **THEN** it stays rated 9 and the report shows the difference

#### Scenario: Run twice
- **WHEN** the same files are applied twice
- **THEN** the second run creates and changes nothing

### Requirement: Nothing skipped in silence
The import SHALL skip games, single episodes and titles without a match, SHALL go on with the rest, and SHALL list each skipped row with its reason.

#### Scenario: No match
- **WHEN** a row has no match in the catalogue
- **THEN** it is reported with its title and IMDb id, and the rest is imported

#### Scenario: Catalogue failure midway
- **WHEN** the catalogue fails for some rows after retrying
- **THEN** those rows are reported as failed, the command ends with an error, and running it again completes them

#### Scenario: Not an IMDb export
- **WHEN** the file lacks the columns the import needs
- **THEN** it stops before writing and names the missing columns
