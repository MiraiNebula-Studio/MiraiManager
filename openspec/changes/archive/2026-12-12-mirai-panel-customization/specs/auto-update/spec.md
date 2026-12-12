# Spec Delta

## MODIFIED Requirements

### Requirement: Update source resolution

Panel and daemon SHALL resolve their update source from an ordered candidate list of `updateSourceUrl` (primary) then `updateSourceUrlFallback` (backup): non-empty values win over their defaults; empties skipped, duplicates collapsed. Fetching moves to the next candidate only on fetch-level failure (timeout, connection error, HTTP non-2xx, redirect limit, invalid JSON). If all candidates fail or are empty, no update is offered. The daemon prefers panel-forwarded values over local configuration. **The candidate defaults SHALL be empty strings, so update detection is disabled on a fresh install and remains disabled until the operator configures a source.** Legacy-default migrations SHALL map the old official defaults (`https://github.com/MCSManager/MCSManager/releases/latest/download/mcsmanager_update_manifest.json` primary, `https://mcsmanager.com/upgrade/manifest.json` backup) to empty strings and SHALL never rewrite an operator-customized URL.

#### Scenario: Fresh install has update detection disabled

- **WHEN** a fresh panel or daemon configuration is created with no source keys
- **THEN** both candidates are empty and no update check contacts any external URL

#### Scenario: Upgraded install with official defaults migrates to disabled

- **WHEN** an existing configuration still carries the old official default source URLs
- **THEN** migration rewrites them to empty strings (update detection disabled)

#### Scenario: Operator custom source wins

- **WHEN** the operator sets `updateSourceUrl` (or the fallback) to any custom URL
- **THEN** that URL is used as-is and is never rewritten by migration

#### Scenario: Dual-empty still disables

- **WHEN** both source fields are empty (the new default state)
- **THEN** no update is offered and upgrade info reports `configured: false`

### Requirement: No outbound telemetry

The panel SHALL NOT make outbound requests to telemetry endpoints (`statistics.mcsmanager.com` or any statistics/reporting host). The legacy business-mode verification call (`checkBusinessMode`) SHALL be removed together with its scheduler, and the `businessMode` config key SHALL be retired (parsed-but-ignored permitted for one release to avoid config-file breakage).

#### Scenario: No statistics beacon

- **WHEN** the panel runs for more than 24 hours
- **THEN** no HTTP request to any statistics endpoint is emitted

#### Scenario: Business-mode check removed

- **WHEN** the panel starts or settings are saved
- **THEN** no business-mode verification request is made and `businessMode` remains `false`
