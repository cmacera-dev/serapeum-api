# library Specification

## Purpose

Holds the owner's films, series, books and games with their rating, review and consumed mark, under one set of rules shared by every client.

## Requirements

### Requirement: Identity of an item
The system SHALL identify an item by its type (`movie`, `tv`, `book` or `game`) together with its catalogue id, and SHALL hold at most one item for each pair.

#### Scenario: Same id under two types
- **WHEN** a film and a game that share the id 550 are saved
- **THEN** the library holds both as separate items

#### Scenario: Malformed id
- **WHEN** a film is saved with the id `0550` or `550/credits`
- **THEN** the request is rejected and the catalogue is not called

#### Scenario: Unknown type
- **WHEN** an item of type `podcast` is saved
- **THEN** the request is rejected and nothing is stored

### Requirement: Save from the catalogue
The system SHALL save an item from its type and catalogue id alone, taking title, year, images, score and details from the catalogue and never from the caller.

#### Scenario: Save a film
- **WHEN** a film is saved by its catalogue id
- **THEN** the item is stored with the catalogue's title, year, images and score
- **AND** it is not consumed and has no rating or review

#### Scenario: Save as already consumed
- **WHEN** a film is saved together with a rating of 8.5
- **THEN** it is stored with that rating and marked as consumed

#### Scenario: Id not in the catalogue
- **WHEN** the catalogue has no title with that id and type
- **THEN** the system answers that it was not found and stores nothing

#### Scenario: Catalogue unavailable
- **WHEN** the catalogue does not answer
- **THEN** the system reports the failure and stores nothing

### Requirement: Saving again changes nothing
The system SHALL return the existing item unchanged, and say that it already existed, when an item already in the library is saved again.

#### Scenario: Saved twice
- **WHEN** a film rated 9 is saved again with a rating of 5
- **THEN** the library still holds one item, rated 9
- **AND** the answer says it was already there

#### Scenario: Two saves at once
- **WHEN** the same item is saved by two requests at the same time
- **THEN** the library holds one item and both requests succeed

### Requirement: Acting on a missing item
The system SHALL answer that an item was not found when it is read, rated, marked or reviewed without being in the library, and SHALL NOT create it.

#### Scenario: Rate a missing item
- **WHEN** an item that is not in the library is rated
- **THEN** the answer is that it was not found, and the library does not change

#### Scenario: Review a missing item
- **WHEN** a review is saved for an item that is not in the library
- **THEN** the answer is that it was not found, not that a review exists

### Requirement: Changes made at the same time
The system SHALL NOT replace a review or remove an item that changed after it was read for that request, and SHALL report the conflict.

#### Scenario: Review changed meanwhile
- **WHEN** a review is being replaced and another request changes the item first
- **THEN** the replacement is refused as a conflict and the newer review stays

### Requirement: Owner rating
The system SHALL accept an owner rating from 1 to 10 with at most one decimal, and SHALL reject any other value without rounding it.

#### Scenario: Valid decimal
- **WHEN** an item is rated 8.5
- **THEN** its rating is 8.5

#### Scenario: Out of range
- **WHEN** an item is rated 0.5 or 10.1
- **THEN** the request is rejected and the previous rating stays

#### Scenario: Too many decimals
- **WHEN** an item is rated 8.55
- **THEN** the request is rejected and the previous rating stays

### Requirement: Rating marks as consumed
The system SHALL mark an item as consumed when it is rated, and SHALL keep the mark when the rating is cleared.

#### Scenario: Rate a pending item
- **WHEN** an item not consumed is rated 7
- **THEN** it is rated 7 and consumed

#### Scenario: Clear the rating
- **WHEN** the rating of a consumed item is cleared
- **THEN** it has no rating and is still consumed

#### Scenario: Contradictory request
- **WHEN** one request rates an item and marks it as not consumed
- **THEN** the request is rejected and the item does not change

### Requirement: Consumed mark
The system SHALL let the owner set or unset the consumed mark of an item without touching its rating or review.

#### Scenario: Unmark a rated item
- **WHEN** a consumed item rated 6 is marked as not consumed
- **THEN** it is not consumed and keeps its rating of 6

### Requirement: Review
The system SHALL hold one free-text review per item, without leading or trailing blank space, and SHALL treat a blank review as no review.

#### Scenario: Write the first review
- **WHEN** a review is saved on an item that has none
- **THEN** the item holds it and its rating and consumed mark do not change

#### Scenario: Review too long
- **WHEN** a review longer than 20,000 characters is saved
- **THEN** the request is rejected and nothing is cut or stored

### Requirement: Replacing or clearing a review is explicit
The system SHALL refuse to replace or clear an existing review unless the request says so explicitly, and SHALL return the previous text when it does.

#### Scenario: Not explicit
- **WHEN** a review is saved on an item that has one, without asking to replace it
- **THEN** the request is refused, the stored review stays and the answer includes it

#### Scenario: Explicit
- **WHEN** the same request asks to replace it
- **THEN** the new review is stored and the answer includes the previous text

### Requirement: Removing owner data needs confirmation
The system SHALL require explicit confirmation to remove an item that is consumed, rated or reviewed, and SHALL return the removed item in full.

#### Scenario: Nothing to lose
- **WHEN** an item without rating, review or consumed mark is removed
- **THEN** it is removed without confirmation

#### Scenario: Unconfirmed
- **WHEN** a rated item is removed without confirmation
- **THEN** it stays, and the answer says what would be lost

#### Scenario: Confirmed
- **WHEN** the same request is confirmed
- **THEN** the item is removed and the answer includes its rating, review and consumed mark

#### Scenario: Not in the library
- **WHEN** an item that is not in the library is removed
- **THEN** the system answers that it was not found

### Requirement: Normalised catalogue score
The system SHALL give every library item and library search result a catalogue score from 0 to 10 with one decimal, whatever scale its source uses, and SHALL give no score when the source has none or reports 0.

#### Scenario: Game
- **WHEN** a game with a source score of 87.3 out of 100 is saved
- **THEN** its catalogue score is 8.7

#### Scenario: Book
- **WHEN** a book with a source score of 4.5 out of 5 is saved
- **THEN** its catalogue score is 9

#### Scenario: Game with two scores
- **WHEN** a game has a community score and a critics' score
- **THEN** the community score is used

#### Scenario: No score
- **WHEN** the source reports 0 or nothing
- **THEN** the item has no catalogue score

### Requirement: Search the catalogue
The system SHALL search titles by category (films and series, books, or games), giving for each result its type, catalogue id, title, year and score, whether it is already in the library, and whether there are more pages.

#### Scenario: Already saved
- **WHEN** a search returns a film that is in the library
- **THEN** that result is marked as saved

#### Scenario: Page emptied by the quality filters
- **WHEN** every result of a page is filtered out and the catalogue has more
- **THEN** the page is empty and says there are more

#### Scenario: No results
- **WHEN** nothing matches
- **THEN** the answer is an empty list, not an error

### Requirement: List the library
The system SHALL list items page by page, filtered by any combination of type, text in the title, consumed mark and rated or not, and SHALL give the total number of matches.

#### Scenario: Pending films
- **WHEN** films not consumed are requested
- **THEN** only those are listed

#### Scenario: Films and series together
- **WHEN** the types `movie` and `tv` are requested
- **THEN** both are listed

#### Scenario: Upper and lower case
- **WHEN** the text is `dune`
- **THEN** a title containing `Dune` is listed

#### Scenario: Special characters in the text
- **WHEN** the text is `100%` or `M*A*S*H`
- **THEN** only titles containing exactly those characters are listed

#### Scenario: Page past the end
- **WHEN** a page beyond the last one is requested
- **THEN** the answer is an empty list, not an error

#### Scenario: Empty library
- **WHEN** the library is empty
- **THEN** the answer is an empty list with a total of 0

### Requirement: Order of the list
The system SHALL order the list by newest first unless asked for oldest first, title, catalogue score, owner rating or type, and SHALL place items without the requested score last.

#### Scenario: Best rated by the owner
- **WHEN** the list is ordered by owner rating
- **THEN** the highest comes first and unrated items come last

#### Scenario: By title
- **WHEN** the list is ordered by title
- **THEN** upper and lower case do not affect the order

#### Scenario: Stable pages
- **WHEN** several items share the same score
- **THEN** no item is repeated or missing across pages

### Requirement: Private storage
The system SHALL keep the library readable and writable only through this API.

#### Scenario: Public database key
- **WHEN** the library is requested from the database with the public key or a signed-in app user
- **THEN** access is denied

#### Scenario: Storage unavailable
- **WHEN** the database does not answer
- **THEN** the system reports the failure and never presents it as an empty library

### Requirement: Independence from AI providers
The system SHALL perform every library action without calling an AI model.

#### Scenario: Model provider down
- **WHEN** the configured AI provider does not answer
- **THEN** items can still be searched, saved, rated, reviewed, listed and removed
