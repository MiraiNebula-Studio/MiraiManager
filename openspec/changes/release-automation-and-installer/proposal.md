# Proposal

## Why

The fork has never published a GitHub Release: the inherited `release.yml` triggers on a manually created "release published" event, and the release list is empty. The release pipeline also still carries upstream-only references — the Windows package downloads the upstream Desktop launcher, and `scripts/build-release-update-packages.mjs` defaults its manifest URLs to `MCSManager/MCSManager`, which would ship a manifest pointing at upstream packages. On top of that, installing the panel today is a multi-step manual procedure (download archive, create directories, run start scripts in terminals), while the team wants an official-style one-click installer that can also set up a daemon-only node for distributed hosts.

## What Changes

- **Tag-driven release automation** (`on: push: tags: ["v*"]` plus `workflow_dispatch` with a tag input): one tag push builds the full artifact set and publishes the GitHub Release automatically (release created with generated notes, assets uploaded, `permissions: contents: write`).
- **Artifact set adjustments**:
  - Remove the upstream Desktop launcher (`mcsmanager-desktop.exe`) from the Windows full package — it is an upstream-specific product, not part of this fork's scope.
  - Attach the new one-click installer (`prod-scripts/setup.sh`) as a release asset, so a stable one-liner URL exists: `https://github.com/MiraiNebula-Studio/MiraiManager/releases/latest/download/setup.sh`.
  - `build-release-update-packages.mjs` default repo changes to `MiraiNebula-Studio/MiraiManager`, keeping manifest package URLs pinned to this repository's releases.
  - The existing asset set is otherwise preserved: linux/windows full + daemon-only install packages, daemon/web update packages, update manifest. `docker.yml` continues to fire on the release-published event created by the workflow.
- **One-click installer `prod-scripts/setup.sh`** (new capability `one-click-installer`, own implementation, Linux only):
  - Modes: install or update the web panel, the daemon, or both (`--install daemon|web|all`, default auto-detect existing components, fresh install = both).
  - Downloads the full release archive from this repository's releases (primary URL `releases/latest/download/`, optional fallback URL / local file via `--install-source`).
  - Provisions a pinned Node.js v22.23.4 inside the install directory (no system-wide install, no `npm install` — `app.js` is a self-contained bundle); arch support x64 / arm64 / armv7l / loong64.
  - Registers and enables systemd services (one per installed component), stops services before an update, and overlays new files over the existing directory — `data/` directories are not part of the archive, so accounts, nodes and instances survive updates.
  - Escape hatches: `--no-service` (environments without systemd), `--install-dir`, `--node-install-dir`.
  - Prints the daemon address/key and panel URL at the end, extracted from the installed configs.
- **README install sections** updated to the one-liner and to this repository's release URLs.

## Capabilities

### Modified Capabilities

- `release-artifacts`:
  - Release publishes the one-click installer script as an asset.
  - Update manifest URLs reference this repository.
  - The Windows package no longer carries a desktop launcher.

### New Capabilities

- `one-click-installer`: contract of `prod-scripts/setup.sh` — component selection (including daemon-only), Node provisioning, systemd service management, data-preserving updates, offline/local source mode, and non-systemd operation.

## Impact

- `.github/workflows/release.yml`: trigger, permissions, tag handling, desktop removal, setup.sh asset.
- `scripts/build-release-update-packages.mjs`: default `--repo` value.
- `prod-scripts/setup.sh`: new file.
- `README.md` (and the Chinese README if present): install instructions.
- No application code (`panel/` / `daemon/` / `common/` / `frontend/`) changes; no i18n keys; existing `docker.yml`, `webpack.yml`, `test.yml` untouched.
- Ordering note: the uncommitted `remove-sso-only-mode` change must be committed and merged before the first release tag is cut.
