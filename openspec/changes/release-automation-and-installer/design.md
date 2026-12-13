# Design

## Context

The release pipeline (`release.yml`) is inherited from upstream and fires on a manually published GitHub Release; the repository has zero releases. The build itself is already well-covered: `build.sh` produces a self-contained `production-code/` (BUNDLE=1), and `scripts/build-release-update-packages.mjs` produces the update packages + manifest. The gap is (a) who triggers the pipeline, (b) upstream-only references inside it, and (c) no one-click install path.

Upstream reference model: `MCSManager/Script` `setup.sh` (~1400 lines, MIT) — root check, distro/arch detection, pinned Node installed into the install dir, download full archive, overlay onto `<install>/<component>`, systemd units per component, data preserved because the archive has no `data/`. Modes: `--install daemon|web|all` with auto-detection of existing components.

## Goals / Non-Goals

- Goals: one tag push → published release with the full asset set; official-style one-liner install; daemon-only node installation; updates that preserve data.
- Non-Goals: Windows installer (upstream also has none; Windows users use the zip); auto-versioning from package.json (tags remain the source of truth); Docker image publishing changes; update-source URL defaults (remain empty per the private-deployment policy in `common/src/upgrade.ts`).

## Decisions

### D1 — Trigger: tag push, not manual release
`on: push: tags: ["v*"]` plus `workflow_dispatch` (tag input). The workflow creates the GitHub Release itself (`softprops/action-gh-release` with `generate_release_notes: true`), so a release is never manually published and `docker.yml` keeps its `release: published` trigger working unchanged. A tag that already has a release re-runs and re-uploads assets (`overwrite_files: true` semantics of the action) — acceptable for a re-tag of the same commit; re-tagging a different commit is forbidden by SOP.

### D2 — Permissions: `contents: write` on the release job only
Minimal workflow permission scope; no org-level default changes.

### D2a — Docker workflow keeps its upstream guards untouched
`docker.yml` pushes to DockerHub only when `github.repository == 'MCSManager/MCSManager'`; on this fork those steps self-disable, and the repo has no `DOCKER_HUB_*` secrets configured, so images publish to `ghcr.io/<owner>/miraimanager-*` only. Out of this change's scope (proposal: keep guards; they are dormant).

### D3 — Drop the upstream Desktop launcher
The Windows full package currently embeds `mcsmanager-desktop.exe` downloaded from upstream releases. That product is not maintained by this fork; shipping a third-party binary we do not build is a supply-chain surface with no benefit. The windows daemon-only package never contained it. No replacement.

### D4 — Manifest repo default
`build-release-update-packages.mjs` `--repo` default changes from `MCSManager/MCSManager` to `MiraiNebula-Studio/MiraiManager`. The workflow does not pass `--repo`, so manifests automatically point at this repo's release assets. This also fixes the existing latent bug that a release built here would emit upstream URLs.

### D5 — Installer is a new script, not a fork of the in-package `install.sh`
`prod-scripts/linux/install.sh` is a no-op compatibility stub inside the archive. The one-click installer lives at `prod-scripts/setup.sh` (repo level, attached as a release asset) so the one-liner URL is stable across releases. Implementation is a fresh, smaller script (target ~400–600 lines, not upstream's 1400): same core flow (root check → detect → install Node if needed → download → overlay → systemd), fewer options (no `--user mcsm` multi-user model, no CN mirror logic, no fallback distro matrix beyond Ubuntu/Debian/CentOS/RHEL best-effort).

### D6 — Service names and layout
Install dir default `/opt/miraimanager` with `web/` and `daemon/` subdirectories (matches the archive's `mcsmanager/web|daemon` layout after extraction — the script renames nothing, it overlays from the extracted `mcsmanager/` subtree). Systemd units `miraimanager-web.service` / `miraimanager-daemon.service` (distinct from upstream `mcsm-*` so both can coexist on one host during migration). `ExecStart` uses the provisioned Node binary path; `Restart=on-failure`.

### D7 — Data preservation
The release archives contain no `data/` directories (verified layout: `daemon/{app.js,lib,package.json}`, `web/{app.js,public,...}`). Update = stop service → `cp -a` overlay → start service. First install creates empty dirs; the panel's first-run wizard handles bootstrap. No backup step (upstream also keeps none for code overlays; `data/` is never deleted by the script).

### D8 — Node provisioning
Pinned v22.23.4 tarball from nodejs.org into `${node_install_dir}/node-v22.23.4-linux-<arch>` (inside the install dir by default). If a system `node` ≥ 22.23.4 exists the script still provisions its own copy (deterministic; avoids PATH drift) — deviation from upstream, which skips provisioning when Node exists. Arch map: x86_64→x64, aarch64→arm64, armv7l→armv7l, loongarch64→loong64; unsupported arch = hard error.

### D9 — daemon-only mode semantics
`--install daemon` installs only the `daemon/` subtree + its systemd unit, and never touches `web/`. The daemon config (`data/Config/global.json`) is generated on first start by the daemon itself; the installer then extracts the key/port from `daemon/data/Config/global.json` after first service start and prints them, mirroring upstream. Panel-side node addition remains a manual UI step (out of scope for the script).

### D10 — Non-systemd environments
`--no-service` skips unit creation/enable/start and prints manual start commands instead (`./start-daemon.sh` / `./start-web.sh` from the archive). Detection: if `systemctl` is unavailable without the flag, the script errors with a hint to pass `--no-service` (explicit failure over silent degradation).

### D11 — Security notes
The installer runs as root (same as upstream). Download verification: upstream does none; we keep none for v1 but pin exact asset URLs per release tag (`releases/latest/download/` is only used for the one-liner fetch of setup.sh itself; the script resolves the latest release tag via the GitHub API and downloads tag-pinned archives, so a re-upload of `latest` cannot retroactively alter an installed host's update target mid-flight). No secrets are printed; the daemon access key IS printed at the end (same as upstream — it is needed to add the node in the panel UI).

### D12 — README and docs
README install sections (en + zh if present) switch to the one-liner `sudo bash <(curl -L ...setup.sh)` plus manual-archive fallback. Docs referencing `mcsmanager_linux_release.tar.gz` from upstream URLs are corrected to this repo.

## Risks / Trade-offs

- Tag-driven releases mean an accidental tag publishes immediately — mitigated by the existing SOP (tag pushes are deliberate, `git tag` + `git push origin <tag>`), and `workflow_dispatch` allows re-runs.
- `latest/download` URLs float; the manifest is tag-pinned (existing behavior), and the installer resolves the tag before downloading archives (D11), so no install/upgrade path depends on a floating target except the initial one-liner fetch of setup.sh itself.
- The script is new code with no upstream base to inherit battle-testing from — mitigated by keeping it small and by a manual end-to-end test matrix on a scratch VM before the first real tag (tasks).

## Migration Plan

1. Commit the pending `remove-sso-only-mode` work first (it is a precondition for the first release).
2. Land this change; push a `v10.23.0` tag when the team decides to release.
3. The workflow builds, creates the release, uploads assets; `docker.yml` then fires on the published release.

## Open Questions

- None blocking; version numbers for the first tag are a release-time decision.
