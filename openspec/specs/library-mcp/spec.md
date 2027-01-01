# library-mcp Specification

## Purpose

Lets the owner manage the library by talking to Claude, through a remote MCP server that nobody else can use.

## Requirements

### Requirement: Library tools
The system SHALL offer through MCP tools to search the catalogue, list the library, read an item, save it, update its rating or consumed mark, save its review and remove it, all under the rules of the `library` capability.

#### Scenario: Tool list
- **WHEN** an authorised client asks for the tools
- **THEN** it receives those seven, each with its description and input schema

#### Scenario: Watched and rated
- **WHEN** a film in the library is updated with a rating of 8.5
- **THEN** the answer shows it rated 8.5 and consumed

### Requirement: Tools declare their effect
The system SHALL declare which tools only read and which can lose data, so that the client can ask the owner before acting.

#### Scenario: Declared effects
- **WHEN** the tools are listed
- **THEN** search, list and read are declared read-only
- **AND** update, review and remove are declared as able to lose data

### Requirement: Owner key
The system SHALL accept MCP requests only with the owner's key in a request header, and SHALL reject them before running any tool otherwise.

#### Scenario: Missing or wrong key
- **WHEN** a request arrives without the key or with a wrong one
- **THEN** it is answered with 401 and no tool runs

#### Scenario: App session
- **WHEN** a request carries a valid app session token instead of the key
- **THEN** it is answered with 401

#### Scenario: Key in the address
- **WHEN** the key is sent in the URL and not in the header
- **THEN** it is answered with 401

### Requirement: Closed by default
The system SHALL refuse every MCP request when no key is configured, while the rest of the API keeps working.

#### Scenario: Not configured
- **WHEN** the server has no key configured, or an unusable one, and an MCP request arrives
- **THEN** it is answered with 503 and `/health` still answers normally

### Requirement: Request limit
The system SHALL limit MCP requests over time apart from the app's limits, counting rejected attempts separately from the owner's requests. The limit is applied by each server instance.

#### Scenario: Failed attempts do not use the owner's quota
- **WHEN** someone sends wrong keys from an address the owner's requests also come from
- **THEN** the owner's requests keep their own quota

#### Scenario: Limit exceeded
- **WHEN** requests exceed the limit
- **THEN** they are answered with 429 until the window passes

### Requirement: Understandable failures
The system SHALL answer a tool failure with what happened and what can be done, without internal details or keys.

#### Scenario: Refused removal
- **WHEN** a rated item is removed without confirmation
- **THEN** the tool answers with an error that names the item, what would be lost and that confirmation is needed

#### Scenario: Unexpected failure
- **WHEN** the database rejects a write for an unexpected reason
- **THEN** the tool answers with a general error, and the detail stays in the server log

### Requirement: Nothing private in the logs
The system SHALL NOT write the owner's key, the credentials of catalogues or database, or the text of reviews to its logs or telemetry.

#### Scenario: Catalogue failure
- **WHEN** a catalogue request fails
- **THEN** the log records the failure without the catalogue's credentials

#### Scenario: Failed review
- **WHEN** saving a review fails
- **THEN** the log records the failure without the key or the review's text
