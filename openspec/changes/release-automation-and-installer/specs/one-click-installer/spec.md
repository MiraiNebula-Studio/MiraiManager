# one-click-installer Specification

## Purpose

Defines the contract of the repository's one-click Linux installer (`prod-scripts/setup.sh`), attached to every GitHub Release as the `setup.sh` asset: component selection, pinned Node.js provisioning, systemd service management, data-preserving updates, offline sources, and non-systemd operation.

## Requirements

### Requirement: Component selection
`prod-scripts/setup.sh` SHALL accept `--install daemon|web|all` to choose which components to install or update. Without the flag it SHALL auto-detect: both when nothing is installed yet, otherwise exactly the already-installed component(s). Daemon-only installation MUST NOT create, modify, or start any web component.

#### Scenario: Fresh default installs both
- **WHEN** the installer runs with no flags on a host with no prior installation
- **THEN** both the web panel and the daemon are installed

#### Scenario: Explicit daemon-only
- **WHEN** the installer runs with `--install daemon`
- **THEN** only the `daemon/` subtree is installed, a daemon systemd unit is registered (unless `--no-service`), and no web unit or web directory is created

#### Scenario: Update touches only installed components
- **WHEN** only the daemon is installed and the installer runs with no flags
- **THEN** the daemon is updated and the web component is neither installed nor started

### Requirement: Pinned Node.js provisioning
The installer SHALL provision Node.js v22.23.4 (per-arch build: x64, arm64, armv7l, loong64) into the install directory and use it for all services; it MUST NOT install Node system-wide and MUST NOT run `npm install` (the shipped `app.js` is a self-contained bundle). Unsupported architectures SHALL abort with an explicit error.

#### Scenario: Node lives inside the install dir
- **WHEN** installation completes on a clean host
- **THEN** a Node v22.23.4 build exists under the install directory and the systemd units' `ExecStart` references that binary

#### Scenario: Unsupported architecture fails explicitly
- **WHEN** the installer runs on an architecture outside the supported map
- **THEN** it aborts with a clear error before making any changes

### Requirement: Data-preserving updates
Updating via the installer SHALL overlay application files onto the existing component directories without deleting or overwriting `data/` directories; services SHALL be stopped before the overlay and restarted after.

#### Scenario: Accounts and nodes survive an update
- **WHEN** a host with existing panel accounts and assigned nodes is updated by re-running the installer
- **THEN** the accounts and node assignments are still present after the update and the services are running again

### Requirement: Local/offline source
`--install-source` SHALL accept either a local absolute path to a release archive or an https URL, overriding the default download from this repository's latest release.

#### Scenario: Offline install from local archive
- **WHEN** the installer runs with `--install-source /path/to/mcsmanager_linux_release.tar.gz`
- **THEN** no archive download from GitHub is attempted and the local archive is used

### Requirement: Non-systemd operation
`--no-service` SHALL skip systemd unit creation, enabling, and starting, and SHALL print manual start/stop commands instead. Without the flag, on a host where `systemctl` is unavailable, the installer SHALL fail with a hint to pass `--no-service`.

#### Scenario: No-service install
- **WHEN** the installer runs with `--no-service` on a host without systemd
- **THEN** components are installed, no units are written, and the printed summary contains manual start commands

### Requirement: Result summary
After installation the installer SHALL print the daemon address and access key (extracted from the daemon's generated config after first start) and the panel URL, plus the systemd service management commands for the installed components. Root privileges SHALL be required for the service path.

#### Scenario: Daemon-only install prints connection info
- **WHEN** a daemon-only installation completes with services enabled
- **THEN** the summary prints the daemon `ws://` address, its access key, and the `miraimanager-daemon.service` management commands
