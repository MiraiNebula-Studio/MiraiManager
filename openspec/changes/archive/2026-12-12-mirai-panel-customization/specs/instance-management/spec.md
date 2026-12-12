# Spec Delta

## ADDED Requirements

### Requirement: Disk usage scan is operator-tunable

The daemon's periodic disk-usage scan SHALL be operator-configurable through daemon configuration with an enable flag and an interval. Defaults SHALL be enabled with a slower default interval than the current fixed schedule. Setting the enable flag to `false` SHALL fully stop periodic scanning without breaking terminal and file-management features.

#### Scenario: Scan disabled on a busy node

- **WHEN** the operator sets the disk-scan enable flag to `false` and restarts the daemon
- **THEN** no periodic disk-usage scan runs while file management and terminals continue to work

#### Scenario: Interval honored

- **WHEN** the operator configures a custom scan interval
- **THEN** the daemon schedules scans at that interval instead of the legacy fixed value

### Requirement: Instance config flush respects external edits

Before the daemon overwrites an `InstanceConfig/<uuid>.json` file from its in-memory state, it SHALL detect whether the on-disk file was modified outside the daemon since the last daemon read (mtime/content comparison against the in-memory baseline). On detection the daemon SHALL skip the overwrite and log a WARN instead of silently clobbering operator edits.

#### Scenario: External edit survives a flush

- **WHEN** an operator edits an instance config file on disk while the daemon is running and the daemon later flushes that config
- **THEN** the daemon detects the external modification, keeps the on-disk content, and logs a warning

#### Scenario: Normal flush unaffected

- **WHEN** no external modification has occurred
- **THEN** flush behavior is identical to upstream (memory state persisted as before)

### Requirement: Config file editor is BigInt-safe

The server config-file editing path SHALL serialize file content without failing when values contain BigInt (e.g. Velocity/endkind server data), so the web editor can open and save such files instead of crashing with "Do not know how to serialize a BigInt".

#### Scenario: BigInt content opens in editor

- **WHEN** a config file contains BigInt values and the operator opens it in the web config editor
- **THEN** the editor opens and saves the file without a serialization crash
