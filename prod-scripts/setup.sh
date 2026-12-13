#!/bin/bash
# MiraiManager one-click installer: install or update the web panel and/or
# daemon from this repository's GitHub Releases, with pinned Node.js
# provisioning and systemd services.
#
# Usage:
#   sudo bash setup.sh [options]
#
# Options:
#   --install daemon|web|all   Component selection (default: auto-detect;
#                              fresh host = all)
#   --install-dir <path>       Installation root (default: /opt/miraimanager)
#   --node-install-dir <path>  Node.js provisioning root (default: install dir)
#   --install-source <path|url>  Local archive path or https URL overriding the
#                              default GitHub download
#   --no-service               Skip systemd unit creation/start (print manual
#                              start commands instead)
#   --force-permission         Proceed even if an existing install is owned by
#                              another user
#
# The release archive contains only application code: app.js is a self-
# contained bundle (no npm install) and data/ directories are never part of
# the archive, so re-running this script updates code in place and preserves
# accounts, nodes and instances.

set -u

# ---------------------------------------------------------------- constants
REPO="MiraiNebula-Studio/MiraiManager"
API_BASE="https://api.github.com"
DOWNLOAD_BASE="https://github.com/${REPO}/releases/download"
PACKAGE_NAME="mcsmanager_linux_release.tar.gz"
NODE_VERSION="v22.23.4"
NODE_URL_BASE="https://nodejs.org/dist"

DEFAULT_INSTALL_DIR="/opt/miraimanager"
SYSTEMD_PREFIX="/etc/systemd/system"
WEB_UNIT="miraimanager-web.service"
DAEMON_UNIT="miraimanager-daemon.service"

# ---------------------------------------------------------------- state
install_dir="${DEFAULT_INSTALL_DIR}"
node_install_dir=""
install_source_path=""
force_permission=false
use_service=true
install_daemon=false
install_web=false
explicit_install=false
resolved_tag=""
install_tmp_dir=""
daemon_key=""
daemon_port=""
web_port=""
node_bin_path=""

# ---------------------------------------------------------------- output
if [ -t 1 ]; then
  C_RED=$'\033[31m'; C_GREEN=$'\033[32m'; C_YELLOW=$'\033[33m'
  C_CYAN=$'\033[36m'; C_BOLD=$'\033[1m'; C_RESET=$'\033[0m'
else
  C_RED=""; C_GREEN=""; C_YELLOW=""; C_CYAN=""; C_BOLD=""; C_RESET=""
fi

info()  { printf "%s[INFO]%s %s\n" "$C_CYAN" "$C_RESET" "$1"; }
ok()    { printf "%s[ OK ]%s %s\n" "$C_GREEN" "$C_RESET" "$1"; }
warn()  { printf "%s[WARN]%s %s\n" "$C_YELLOW" "$C_RESET" "$1"; }
fail()  { printf "%s[FAIL]%s %s\n" "$C_RED$C_BOLD" "$C_RESET" "$1" >&2; }
die()   { fail "$1"; cleanup_tmp; exit 1; }

cleanup_tmp() {
  if [ -n "$install_tmp_dir" ] && [ -d "$install_tmp_dir" ]; then
    rm -rf "$install_tmp_dir" && info "Cleaned up temporary directory: $install_tmp_dir"
  fi
}
trap 'fail "Unexpected error at line $LINENO"; cleanup_tmp; exit 99' ERR
trap 'fail "Interrupted"; cleanup_tmp; exit 130' INT TERM

# ---------------------------------------------------------------- helpers
need_root() {
  # MSYS/Git-Bash on Windows always reports a non-root uid; the service path
  # is Linux-only anyway, so only enforce root on real Linux hosts.
  if [ "$(uname -s)" = "Linux" ] && [ "$(id -u)" -ne 0 ]; then
    die "This script must run as root (service management and /opt writes). Try: sudo bash $0 $*"
  fi
}

have() { command -v "$1" >/dev/null 2>&1; }

fetch() {
  # fetch <url> <outfile> — curl with wget fallback
  if have curl; then
    curl -fSL --retry 3 -o "$2" "$1"
  elif have wget; then
    wget -q --tries=3 -O "$2" "$1"
  else
    return 1
  fi
}

detect_arch() {
  case "$(uname -m)" in
    x86_64)     echo "x64" ;;
    aarch64)    echo "arm64" ;;
    armv7l)     echo "armv7l" ;;
    loongarch64) echo "loong64" ;;
    *)          echo "" ;;
  esac
}

parse_args() {
  while [ $# -gt 0 ]; do
    case "$1" in
      --install)
        [ -n "${2:-}" ] || die "--install requires a value: daemon|web|all"
        case "$2" in
          daemon) install_daemon=true; install_web=false ;;
          web)    install_daemon=false; install_web=true ;;
          all)    install_daemon=true; install_web=true ;;
          *) die "Invalid --install value '$2'. Expected daemon, web or all." ;;
        esac
        explicit_install=true
        shift 2
        ;;
      --install-dir)
        [ -n "${2:-}" ] || die "--install-dir requires a path"
        install_dir="${2%/}"
        shift 2
        ;;
      --node-install-dir)
        [ -n "${2:-}" ] || die "--node-install-dir requires a path"
        node_install_dir="${2%/}"
        shift 2
        ;;
      --install-source)
        [ -n "${2:-}" ] || die "--install-source requires a path or URL"
        install_source_path="$2"
        shift 2
        ;;
      --no-service)
        use_service=false
        shift
        ;;
      --force-permission)
        force_permission=true
        shift
        ;;
      -h|--help)
        sed -n '2,25p' "$0" | sed 's/^# \{0,1\}//'
        exit 0
        ;;
      *)
        die "Unknown argument: $1 (see --help)"
        ;;
    esac
  done
}

# Decide components when --install was not given: install exactly what already
# exists; on a fresh host install both.
auto_detect_components() {
  [ "$explicit_install" = true ] && return 0

  local d_found=false w_found=false
  [ -d "$install_dir/daemon" ] && d_found=true
  [ -d "$install_dir/web" ] && w_found=true

  if [ "$d_found" = false ] && [ "$w_found" = false ]; then
    info "No existing installation detected — installing both components."
    install_daemon=true
    install_web=true
  elif [ "$d_found" = true ] && [ "$w_found" = false ]; then
    info "Existing daemon-only installation detected."
    install_daemon=true
  elif [ "$d_found" = false ] && [ "$w_found" = true ]; then
    info "Existing web-only installation detected."
    install_web=true
  else
    info "Existing full installation detected."
    install_daemon=true
    install_web=true
  fi
}

check_permission_barrier() {
  [ "$force_permission" = true ] && return 0
  [ -d "$install_dir" ] || return 0
  local owner
  owner="$(stat -c '%U' "$install_dir" 2>/dev/null || echo "")"
  if [ -n "$owner" ] && [ "$owner" != "root" ] && [ "$owner" != "$(id -un)" ]; then
    die "Install directory $install_dir is owned by '$owner'. Re-run with --force-permission to proceed."
  fi
}

resolve_release_tag() {
  [ -n "$install_source_path" ] && return 0

  info "Resolving latest release tag from GitHub..."
  local api_url="${API_BASE}/repos/${REPO}/releases/latest"
  local body
  body="$(fetch "$api_url" /dev/stdout 2>/dev/null)" \
    || die "Cannot reach ${api_url}. Pass --install-source to install from a local archive or fixed URL."

  resolved_tag="$(printf '%s' "$body" | grep -o '"tag_name": *"[^"]*"' | head -1 | sed 's/.*"tag_name": *"\([^"]*\)".*/\1/')"
  [ -n "$resolved_tag" ] || die "Could not parse the latest release tag from the GitHub API response."
  ok "Latest release: ${resolved_tag}"
}

download_and_extract() {
  local archive_path="${TMP_DIR:-/tmp}/${PACKAGE_NAME}"
  local extracted_path
  extracted_path="$(mktemp -d /tmp/miraimanager.XXXXXX)"
  install_tmp_dir="$extracted_path"

  if [ -n "$install_source_path" ]; then
    case "$install_source_path" in
      http://*|https://*)
        info "Downloading archive from --install-source URL..."
        fetch "$install_source_path" "$archive_path" || die "Download failed: $install_source_path"
        ;;
      *)
        [ -f "$install_source_path" ] || die "--install-source file not found: $install_source_path"
        info "Using local archive: $install_source_path"
        cp "$install_source_path" "$archive_path"
        ;;
    esac
  else
    local archive_url="${DOWNLOAD_BASE}/${resolved_tag}/${PACKAGE_NAME}"
    info "Downloading ${archive_url} ..."
    fetch "$archive_url" "$archive_path" || die "Archive download failed: $archive_url"
  fi

  info "Extracting archive..."
  tar -xzf "$archive_path" -C "$extracted_path" || die "Archive extraction failed."
  rm -f "$archive_path"

  [ -d "$extracted_path/mcsmanager/daemon" ] || die "Archive layout unexpected: mcsmanager/daemon not found after extraction."
}

install_node() {
  local node_root="${node_install_dir:-$install_dir}"
  local arch
  arch="$(detect_arch)"
  local node_path="${node_root}/node-${NODE_VERSION}-linux-${arch}"
  node_bin_path="${node_path}/bin/node"

  if [ -x "$node_bin_path" ]; then
    ok "Node.js ${NODE_VERSION} already provisioned: $node_bin_path"
    return 0
  fi

  local node_tarball node_url
  [ -n "$arch" ] || die "Unsupported architecture: $(uname -m). Supported: x86_64, aarch64, armv7l, loongarch64."

  node_tarball="node-${NODE_VERSION}-linux-${arch}.tar.gz"
  node_url="${NODE_URL_BASE}/${NODE_VERSION}/${node_tarball}"

  info "Provisioning Node.js ${NODE_VERSION} (${arch})..."
  mkdir -p "$node_root"
  fetch "$node_url" "/tmp/${node_tarball}" || die "Node.js download failed: $node_url"
  tar -xzf "/tmp/${node_tarball}" -C "$node_root" || die "Node.js extraction failed."
  rm -f "/tmp/${node_tarball}"

  [ -x "$node_bin_path" ] || die "Provisioned node binary not found at $node_bin_path"
  ok "Node.js ${NODE_VERSION} installed: $node_bin_path"
}

stop_services() {
  if [ "$use_service" = false ]; then
    warn "--no-service: assuming any manually started processes are stopped by the operator."
    return 0
  fi
  have systemctl || return 0
  systemctl stop "$WEB_UNIT" 2>/dev/null && ok "Stopped ${WEB_UNIT}" || true
  systemctl stop "$DAEMON_UNIT" 2>/dev/null && ok "Stopped ${DAEMON_UNIT}" || true
}

overlay_component() {
  # overlay_component <web|daemon> — copy code over the existing directory,
  # preserving data/ (never part of the release archive, never deleted here).
  local component="$1"
  local src="${install_tmp_dir}/mcsmanager/${component}"
  local dst="${install_dir}/${component}"

  [ -d "$src" ] || die "Extracted archive missing component directory: $src"

  mkdir -p "$install_dir" "$dst"
  cp -a "$src"/. "$dst"/ || die "Failed to overlay $src onto $dst"
  ok "Installed ${component} code into ${dst}"
}

create_systemd_unit() {
  local component="$1"
  local unit="${component}"

  local service_path="${SYSTEMD_PREFIX}/miraimanager-${unit}.service"
  local exec_start="${node_bin_path} --enable-source-maps --max-old-space-size=8192 app.js"

  info "Writing systemd unit: $service_path"
  cat > "$service_path" <<EOF
[Unit]
Description=MiraiManager ${unit}
After=network.target

[Service]
Type=simple
WorkingDirectory=${install_dir}/${unit}
ExecStart=${exec_start}
ExecReload=/bin/kill -s HUP \$MAINPID
ExecStop=/bin/kill -s TERM \$MAINPID
Restart=on-failure
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
EOF

  chmod 644 "$service_path"
  ok "Created $service_path"
}

enable_and_start() {
  systemctl daemon-reload
  if [ "$install_web" = true ]; then
    systemctl enable "$WEB_UNIT" >/dev/null 2>&1 || warn "Could not enable ${WEB_UNIT}"
    systemctl restart "$WEB_UNIT" || die "Failed to start ${WEB_UNIT}"
    ok "Started ${WEB_UNIT}"
  fi
  if [ "$install_daemon" = true ]; then
    systemctl enable "$DAEMON_UNIT" >/dev/null 2>&1 || warn "Could not enable ${DAEMON_UNIT}"
    systemctl restart "$DAEMON_UNIT" || die "Failed to start ${DAEMON_UNIT}"
    ok "Started ${DAEMON_UNIT}"
  fi
}

wait_for_config() {
  # Give each service a few seconds to generate its config files before we
  # extract ports/keys for the summary.
  sleep 5
}

extract_connection_info() {
  if [ "$install_daemon" = true ]; then
    local cfg="${install_dir}/daemon/data/Config/global.json"
    if [ -f "$cfg" ]; then
      daemon_key="$(grep -o '"key": *"[^"]*"' "$cfg" | head -1 | sed 's/.*"key": *"\([^"]*\)".*/\1/')"
      daemon_port="$(grep -o '"port": *[0-9]*' "$cfg" | head -1 | sed 's/.*"port": *\([0-9]*\).*/\1/')"
    else
      warn "Daemon config not found yet: $cfg (check service logs if it just started for the first time)"
    fi
  fi
  if [ "$install_web" = true ]; then
    local cfg="${install_dir}/web/data/SystemConfig/config.json"
    if [ -f "$cfg" ]; then
      web_port="$(grep -o '"httpPort": *[0-9]*' "$cfg" | head -1 | sed 's/.*"httpPort": *\([0-9]*\).*/\1/')"
    fi
    [ -n "$web_port" ] || web_port="23333"
  fi
}

print_summary() {
  local ip
  ip="$(hostname -I 2>/dev/null | awk '{print $1}')"
  [ -n "$ip" ] || ip="YOUR-IP"

  printf "\n%s===== MiraiManager installation summary =====%s\n\n" "$C_BOLD" "$C_RESET"
  printf "Install directory: %s\n" "$install_dir"

  if [ "$install_daemon" = true ]; then
    printf "\nDaemon:\n"
    printf "  Address:  ws://%s:%s\n" "$ip" "${daemon_port:-24444}"
    if [ -n "$daemon_key" ]; then
      printf "  Key:      %s\n" "$daemon_key"
    else
      printf "  Key:      (not detected — see %s/daemon/data/Config/global.json after first start)\n" "$install_dir"
    fi
    if [ "$use_service" = true ]; then
      printf "  Service:  systemctl {start|stop|restart|status} %s\n" "$DAEMON_UNIT"
    fi
  fi

  if [ "$install_web" = true ]; then
    printf "\nWeb panel:\n"
    printf "  URL:      http://%s:%s\n" "$ip" "$web_port"
    if [ "$use_service" = true ]; then
      printf "  Service:  systemctl {start|stop|restart|status} %s\n" "$WEB_UNIT"
    fi
  fi

  if [ "$use_service" = false ]; then
    printf "\n%sSystemd is disabled (--no-service). Start manually:%s\n" "$C_YELLOW" "$C_RESET"
    [ "$install_daemon" = true ] && printf "  cd %s/daemon && %s app.js\n" "$install_dir" "$node_bin_path"
    [ "$install_web" = true ] && printf "  cd %s/web && %s app.js\n" "$install_dir" "$node_bin_path"
  fi

  printf "\nNotes:\n"
  printf "  - Re-run this script to update; data/ directories are preserved.\n"
  printf "  - Open the ports above in your firewall if accessing remotely.\n\n"
}

verify_no_systemd_service_path() {
  if [ "$use_service" = true ] && ! have systemctl; then
    die "systemctl not found on this host. Pass --no-service to install without systemd services."
  fi
}

main() {
  need_root "$@"
  parse_args "$@"
  [ -n "$(detect_arch)" ] || die "Unsupported architecture: $(uname -m). Supported: x86_64, aarch64, armv7l, loongarch64."

  auto_detect_components
  verify_no_systemd_service_path
  check_permission_barrier
  resolve_release_tag
  download_and_extract
  install_node
  stop_services

  if [ "$install_web" = true ]; then
    overlay_component "web"
  fi
  if [ "$install_daemon" = true ]; then
    overlay_component "daemon"
  fi

  if [ "$use_service" = true ]; then
    [ "$install_web" = true ] && create_systemd_unit "web"
    [ "$install_daemon" = true ] && create_systemd_unit "daemon"
    enable_and_start
    wait_for_config
  fi

  extract_connection_info
  cleanup_tmp
  print_summary
}

main "$@"
