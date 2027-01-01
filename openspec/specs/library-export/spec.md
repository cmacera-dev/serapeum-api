# library-export Specification

## Purpose

Gives the owner a complete copy of the library in a readable file, which also serves as its backup.

## Requirements

### Requirement: Complete export
The export SHALL write every item with all its fields to one JSON file, with the date, the format version and the number of items.

#### Scenario: Large library
- **WHEN** a library of 2,500 items is exported
- **THEN** the file holds 2,500 items and states that number

#### Scenario: Empty library
- **WHEN** the library is empty
- **THEN** the file is written with an empty list and a count of 0

### Requirement: The export can be restored
The export SHALL hold what is needed to rebuild the same library in an empty one, following a documented procedure.

#### Scenario: Round trip
- **WHEN** an export is loaded into an empty library as documented
- **THEN** exporting again gives the same items with the same values and dates

### Requirement: No partial files
The export SHALL leave no file that looks complete when it fails, and SHALL NOT overwrite an existing file.

#### Scenario: Failure midway
- **WHEN** the database fails during the export
- **THEN** the command ends with an error and there is no file at the destination

#### Scenario: Destination exists
- **WHEN** the destination file already exists
- **THEN** the command refuses and the file does not change

### Requirement: Private data stays out of the repository
The export SHALL refuse a destination inside this repository.

#### Scenario: Path inside the repository
- **WHEN** the destination is a folder of the repository
- **THEN** the command refuses and explains why
