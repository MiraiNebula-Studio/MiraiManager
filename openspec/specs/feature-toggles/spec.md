# feature-toggles Specification

## Purpose

Fork-specific capability introduced by the MiraiManager panel customization change (2026-12-12). See the change archive for rationale.

## Requirements



### Requirement: Optional feature toggles

The panel system configuration SHALL provide operator-configurable toggles `featureToggle.market` and `featureToggle.steam`, both **defaulting to `false`**, editable in the Settings UI, persisted in the panel config file, and exposed to the frontend via the existing settings/config bootstrap payload.

#### Scenario: Defaults are off

- **WHEN** a fresh panel configuration is created with no toggle keys
- **THEN** both `featureToggle.market` and `featureToggle.steam` resolve to `false`

#### Scenario: Toggle persisted and exposed

- **WHEN** the operator sets a toggle and saves settings, then the frontend bootstraps
- **THEN** the bootstrap payload carries the saved toggle values



### Requirement: Template market gating

When `featureToggle.market` is `false`, the frontend SHALL hide all template-market entries (route navigation, header menu, settings editor entry, the market header inside the create dialog) and SHALL hide the preset-template option in the instance creation flow (manual creation methods — archive upload, Docker image, existing files — remain available regardless of this toggle). The panel SHALL reject market-driven preset operations with an explicit localized "template market is disabled" error without contacting the configured market address. When `true`, market behavior SHALL be identical to upstream.

#### Scenario: Market hidden and rejected

- **WHEN** `featureToggle.market` is `false`
- **THEN** no market entry renders in the UI, the instance creation flow offers only manual methods, and a direct preset fetch returns an explicit disabled error

#### Scenario: Market enabled restores upstream behavior

- **WHEN** `featureToggle.market` is `true`
- **THEN** the market route, menus and preset fetching work exactly as upstream



### Requirement: Steam quick-start gating

When `featureToggle.steam` is `false`, the frontend SHALL hide the Steam quick-start tab, the Steam instance-type option and Steam-specific config entries, and the panel SHALL refuse creation of Steam-type instances (`steam/universal`, `steam/terraria`) with an explicit localized "Steam support is disabled" error. When `true`, Steam behavior SHALL be identical to upstream.

#### Scenario: Steam creation rejected

- **WHEN** `featureToggle.steam` is `false` and an instance creation request targets a Steam type
- **THEN** the panel refuses creation with an explicit disabled error

#### Scenario: Steam UI hidden

- **WHEN** `featureToggle.steam` is `false`
- **THEN** no Steam tab or type option renders in quick-start or create-instance flows



### Requirement: Update source resolution

Panel and daemon SHALL resolve their update source from an ordered candidate list of `updateSourceUrl` (primary) then `updateSourceUrlFallback` (backup): non-empty values win over their defaults; empties skipped, duplicates collapsed. Fetching moves to the next candidate only on fetch-level failure. If all candidates fail or are empty, no update is offered. The daemon prefers panel-forwarded values over local configuration. **Both candidate defaults SHALL be empty strings — update detection is disabled on a fresh install until the operator configures a source.** Legacy-default migrations SHALL map the old official defaults to empty and SHALL never rewrite an operator-customized URL.

#### Scenario: Fresh install has update detection disabled

- **WHEN** a fresh panel or daemon configuration is created with no source keys
- **THEN** both candidates are empty and no update check contacts any external URL

#### Scenario: Upgraded install with official defaults migrates to disabled

- **WHEN** an existing configuration still carries the old official default source URLs
- **THEN** migration rewrites them to empty strings

#### Scenario: Operator custom source wins

- **WHEN** the operator sets any custom source URL
- **THEN** that URL is used as-is and never rewritten by migration