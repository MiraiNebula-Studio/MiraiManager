# panel-branding Specification

## Purpose

Fork-specific capability introduced by the MiraiManager panel customization change (2026-12-12). See the change archive for rationale.

## Requirements



### Requirement: Fork product identity

The panel SHALL present the product identity "MiraiManager-Panel" in all externally visible surfaces: the frontend document title, login page footer, About page product name, the `X-Powered-By` HTTP response header, panel and daemon startup banners, the default frontend layout `pageTitle`, and the 2FA issuer string. The version numbers displayed SHALL continue to follow the upstream version line carried in the module `package.json` files (no fork-specific version scheme).

#### Scenario: Browser title and login page

- **WHEN** a user opens the panel web UI
- **THEN** the document title is "MiraiManager Panel" and the login footer shows MiraiManager branding

#### Scenario: HTTP response header

- **WHEN** any panel HTTP response is observed
- **THEN** the `X-Powered-By` header value is "MiraiManager-Panel"

### Requirement: About page attribution

The About page SHALL display both an original-author copyright notice for MCSManager and a development statement for MiraiNebula-Studio ("Developed by MiraiNebula-Studio, forked from MCSManager"). The Apache-2.0 `LICENSE` file SHALL remain unmodified.

#### Scenario: Attribution lines are shown together

- **WHEN** an operator opens the About section in Settings
- **THEN** both the MCSManager copyright and the MiraiNebula-Studio development statement are visible

### Requirement: Fork logo assets

The frontend SHALL ship the operator-provided MiraiManager banner as the default header/sidebar logo asset and the matching favicon, replacing `frontend/src/assets/logo.png` and `frontend/public/favicon.ico`.

#### Scenario: Header logo replaced

- **WHEN** the header or sidebar renders without an operator-uploaded custom logo
- **THEN** the default logo is the MiraiManager banner



### Requirement: Local agent settings not tracked

The repository SHALL NOT track `.claude/settings.local.json` in git; the path SHALL be gitignored while the local file is preserved on disk.

#### Scenario: Local agent settings stay local

- **WHEN** `git status` runs on a checkout with a modified `.claude/settings.local.json`
- **THEN** the file does not appear as tracked or modified