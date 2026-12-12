# Spec Delta

## ADDED Requirements

### Requirement: Persisted panel data file permissions

The panel persistence layer SHALL write JSON data files with file mode 0o600, including user records that contain apiKey and password hashes, and SHALL tighten existing world-readable files to 0o600 when rewriting them. Panel data directories SHALL be created with restrictive permissions where the platform supports it.

#### Scenario: New user file is owner-only

- **WHEN** a user record is created or updated
- **THEN** the corresponding JSON file on disk has mode 0o600

#### Scenario: Legacy world-readable file tightened

- **WHEN** an existing 0o644 user record file is rewritten by the panel
- **THEN** the file mode becomes 0o600

#### Scenario: Sensitive files unaffected in content

- **WHEN** the permission change is applied
- **THEN** file contents and the atomic tmp-file + rename write pattern are unchanged
