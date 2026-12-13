# Tasks

## 1. Release workflow

- [x] 1.1 `.github/workflows/release.yml`: add `permissions: contents: write`; change trigger to tag push (`v*`) + `workflow_dispatch` (input `tag`, checkout that ref).
- [x] 1.2 `release.yml`: remove the MCSManager-Desktop download step and the `rm mcsmanager/mcsmanager-desktop.exe` cleanup (D3).
- [x] 1.3 `release.yml`: copy `prod-scripts/setup.sh` into the release assets upload step (asset name `setup.sh`).
- [x] 1.4 `release.yml`: replace the manual-release trigger assumptions — create the release with `softprops/action-gh-release@v2` (`generate_release_notes: true`, `files:` list unchanged otherwise).
- [x] 1.5 `scripts/build-release-update-packages.mjs`: change the default `--repo` to `MiraiNebula-Studio/MiraiManager` (D4).
- [ ] 1.6 Dry-run validation: on a scratch branch, `workflow_dispatch` the modified workflow against a pre-release tag; verify assets, manifest URLs, and that `docker.yml` fires. (Requires push permission; do before first public tag.)

## 2. One-click installer `prod-scripts/setup.sh`

- [x] 2.1 Skeleton: root check, arg parsing (`--install daemon|web|all`, `--install-dir`, `--node-install-dir`, `--install-source <path|url>`, `--no-service`, `--force-permission`), colored output helpers, `set -u` + ERR trap.
- [x] 2.2 OS/arch detection: best-effort distro detection (Ubuntu/Debian/CentOS/RHEL; warn-and-continue elsewhere), arch map x86_64/aarch64/armv7l/loongarch64 with hard error on unsupported.
- [x] 2.3 Component detection: existing `miraimanager-web.service` / `miraimanager-daemon.service` or install dirs decide the auto mode; explicit `--install` overrides (D9 semantics for daemon-only).
- [x] 2.4 Node provisioning: resolve latest release tag via GitHub API (`repos/MiraiNebula-Studio/MiraiManager/releases/latest`), download the tag-pinned full archive (primary; `--install-source` fallback URL/local file), verify the tarball extracts, keep the pinned Node v22.23.4 tarball download with per-arch URL mapping (D8).
- [x] 2.5 Overlay install: stop existing services first; `cp -a` the extracted `mcsmanager/web` → `<install-dir>/web` and/or `mcsmanager/daemon` → `<install-dir>/daemon`; never touch `data/` (D7); clean the extracted temp dir.
- [x] 2.6 systemd path: write `miraimanager-{web,daemon}.service` units (WorkingDirectory per component, ExecStart with provisioned node, `Restart=on-failure`, `Environment=NODE_ENV=production`), daemon-reload, enable, restart (D6).
- [x] 2.7 `--no-service` path: skip units; print manual start/stop commands (D10).
- [x] 2.8 Result summary: extract daemon key/port from `daemon/data/Config/global.json` and web port from `web/data/SystemConfig/config.json` after first start; print addresses, firewall note, service commands (D11 — the daemon key is printed, it is required to add the node).
- [x] 2.9 Shellcheck clean (`shellcheck prod-scripts/setup.sh`) and `bash -n` syntax check.

## 3. Docs

- [x] 3.1 README.md (en): replace the manual install sections with the one-liner + daemon-only example + manual archive fallback; fix any upstream release URLs to this repo (D12).
- [x] 3.2 Chinese README (if a zh README exists at `README_ZH.md` or similar): same updates (D12).

## 4. Verification

- [x] 4.1 Local dry-run of the installer against a fake install root with `--install-source <local archive>` and `--no-service`: correct overlay, no data/ deletion, temp cleaned, summary prints.
- [ ] 4.2 Scratch-VM end-to-end (Ubuntu 22.04): one-liner install `--install all`, services active, panel reachable on 23333, daemon key extraction works; then re-run the script as an update and confirm accounts/nodes survive.
- [ ] 4.3 Scratch-VM end-to-end daemon-only: `--install daemon` on a second host; add the node from the panel UI; verify instance lifecycle.
- [x] 4.4 Full test suites still green (`mcsmanager-test` one-pass loop) — no application code changes expected, run to prove it.
