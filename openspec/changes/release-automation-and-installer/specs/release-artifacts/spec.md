# release-artifacts Delta

## MODIFIED Requirements

### Requirement: Release publishes the one-click installer
A GitHub Release SHALL publish the one-click installer script as asset `setup.sh`, built from the same revision as the release tag, so the stable one-liner URL `https://github.com/MiraiNebula-Studio/MiraiManager/releases/latest/download/setup.sh` always serves the installer of the most recent release.

#### Scenario: Installer asset present
- **WHEN** the release assets of a new build are listed
- **THEN** `setup.sh` is present among them

#### Scenario: One-liner resolves to a working installer
- **WHEN** `bash <(curl -L https://github.com/MiraiNebula-Studio/MiraiManager/releases/latest/download/setup.sh) --install all` runs on a supported Linux host
- **THEN** the installer downloads the tag-pinned full archive of the latest release and completes installation without further manual steps

### Requirement: Update manifest URLs reference this repository
`mcsmanager_update_manifest.json` package URLs SHALL point at release assets of `MiraiNebula-Studio/MiraiManager`, pinned to the release tag.

#### Scenario: Manifest URLs are repo-local
- **WHEN** the manifest's `url` fields are read
- **THEN** each URL matches `https://github.com/MiraiNebula-Studio/MiraiManager/releases/download/<tag>/...` for the release's own tag

### Requirement: Windows package excludes the upstream desktop launcher
The Windows full install package MUST NOT contain `mcsmanager-desktop.exe` or any other upstream-only launcher binary.

#### Scenario: Desktop launcher absent
- **WHEN** `mcsmanager_windows_release.zip` is extracted
- **THEN** no `mcsmanager-desktop.exe` entry exists

### Requirement: Release automation is tag-driven
The release build SHALL run on pushing a tag matching `v*` (and via `workflow_dispatch`), creating the GitHub Release itself; manual release publication is no longer a trigger.

#### Scenario: Tag push produces a release
- **WHEN** a `v*` tag is pushed to the repository
- **THEN** the workflow builds, creates a GitHub Release for that tag with generated notes, and uploads the full asset set

#### Scenario: Docker build follows the release
- **WHEN** the release created by the workflow is published
- **THEN** the docker workflow triggers on the release-published event unchanged
