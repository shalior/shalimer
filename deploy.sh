#!/usr/bin/env bash
#
# Shalimer Deployment Script for Debian/Ubuntu VPS
# Deploys backend to systemd with Nginx reverse proxy.
# Can be run and rerun idempotently to apply code updates or configuration changes.
#
set -euo pipefail

# ==============================================================================
# Deployment Configuration (edit here, set env vars, or pass CLI flags)
# ==============================================================================
_ENV_BACKEND_HOST_SET=false
_ENV_BACKEND_PORT_SET=false
[ -n "${BACKEND_HOST:-}" ] && _ENV_BACKEND_HOST_SET=true
[ -n "${BACKEND_PORT:-}" ] && _ENV_BACKEND_PORT_SET=true

# Public base URL where Shalimer will be reachable (with optional subpath).
# Required on first deploy; later runs reuse the URL saved in /etc/shalimer/base-url.
# Examples:
#   https://example.com/shalimer  (subpath /shalimer)
#   https://todo.example.com      (root / on a dedicated domain)
DOMAIN_URL="${DOMAIN_URL:-}"
SAVED_BASE_URL_FILE="/etc/shalimer/base-url"

# Path or filename of the Nginx site configuration file.
# Leave empty to auto-detect from the hostname in DOMAIN_URL.
NGINX_CONF="${NGINX_CONF:-}"

# GitHub repository and release tag to install from (e.g. "latest", "v0.9.0", "0.9.0").
GITHUB_REPO="${GITHUB_REPO:-shalior/shalimer}"
RELEASE_VERSION="${RELEASE_VERSION:-${SHALIMER_VERSION:-latest}}"

# Local backend bind address and port (stored in /etc/shalimer/shalimer.env).
_DEFAULT_BACKEND_HOST="127.0.0.1"
_DEFAULT_BACKEND_PORT="8000"
BACKEND_HOST="${BACKEND_HOST:-${_DEFAULT_BACKEND_HOST}}"
BACKEND_PORT="${BACKEND_PORT:-${_DEFAULT_BACKEND_PORT}}"
[ "${BACKEND_HOST}" != "${_DEFAULT_BACKEND_HOST}" ] && _ENV_BACKEND_HOST_SET=true
[ "${BACKEND_PORT}" != "${_DEFAULT_BACKEND_PORT}" ] && _ENV_BACKEND_PORT_SET=true

# Set to "true" (or pass --create-nginx) to create a new Nginx vhost if missing.
CREATE_NGINX_CONF="${CREATE_NGINX_CONF:-false}"

# Visual formatting
if [ -t 1 ]; then
  BOLD=$'\033[1m'
  GREEN=$'\033[0;32m'
  YELLOW=$'\033[0;33m'
  RED=$'\033[0;31m'
  CYAN=$'\033[0;36m'
  RESET=$'\033[0m'
else
  BOLD=""
  GREEN=""
  YELLOW=""
  RED=""
  CYAN=""
  RESET=""
fi

SCRIPT_SOURCE="${BASH_SOURCE[0]:-}"
REPO_ROOT=""
if [ -n "${SCRIPT_SOURCE}" ] && [ -f "${SCRIPT_SOURCE}" ]; then
  REPO_ROOT="$(cd "$(dirname "${SCRIPT_SOURCE}")" && pwd)"
fi

TMP_DIR=""
cleanup() {
  if [ -n "${TMP_DIR}" ] && [ -d "${TMP_DIR}" ]; then
    rm -rf "${TMP_DIR}"
  fi
}
trap cleanup EXIT INT TERM

# Forward token management commands if requested
if [ "${1:-}" = "token" ] || [ "${1:-}" = "tokens" ]; then
  shift
  if [ -n "${REPO_ROOT}" ] && [ -f "${REPO_ROOT}/scripts/manage-tokens.sh" ]; then
    exec bash "${REPO_ROOT}/scripts/manage-tokens.sh" "$@"
  elif [ -x /usr/local/bin/shalimer-tokens ]; then
    exec /usr/local/bin/shalimer-tokens "$@"
  else
    echo -e "${RED}Error: shalimer-tokens is not installed yet. Run deploy.sh first.${RESET}" >&2
    exit 1
  fi
fi

usage() {
  cat <<EOF
${BOLD}Shalimer Backend Deployment Script${RESET}

Usage:
  sudo ./deploy.sh [options]
  ./deploy.sh tokens <command>      Manage access tokens

Options:
  --url, --domain-url <url>         Public URL where Shalimer is served
                                    (required on first deploy; default: URL
                                    saved in ${SAVED_BASE_URL_FILE})
  --version, --release <tag|latest> GitHub release tag to deploy (default: ${RELEASE_VERSION})
  --repo <owner/name>               GitHub repository for releases (default: ${GITHUB_REPO})
  --nginx-conf, --nginx <path>      Path or filename of Nginx server block config
                                    (default: auto-detected from DOMAIN_URL host)
  --host <host>                     Local backend bind host (default: ${BACKEND_HOST})
  --port <port>                     Local backend bind port (default: ${BACKEND_PORT})
  --create-nginx                    Create a new Nginx vhost if no config is found
  -h, --help                        Show this help message

Environment Variables:
  DOMAIN_URL                        Public URL (e.g. https://example.com/shalimer or https://todo.example.com)
  RELEASE_VERSION / SHALIMER_VERSION Release tag or "latest" (default: latest)
  GITHUB_REPO                       GitHub repo in owner/name format (default: shalior/shalimer)
  NGINX_CONF                        Nginx config path or filename (e.g. /etc/nginx/sites-enabled/example.com)
  BACKEND_HOST                      Local backend bind host
  BACKEND_PORT                      Local backend bind port
  CREATE_NGINX_CONF                 Set to "true" to create a new Nginx vhost if missing

Examples:
  sudo ./deploy.sh --url https://example.com/shalimer
  sudo ./deploy.sh                  # redeploy latest release using the saved URL
  sudo ./deploy.sh --version v0.9.0 --url https://example.com/shalimer
  sudo ./deploy.sh --url https://example.com/shalimer --nginx-conf /etc/nginx/sites-enabled/example.com
  sudo ./deploy.sh --url https://todo.example.com --create-nginx
  sudo DOMAIN_URL="https://todo.example.com" CREATE_NGINX_CONF=true ./deploy.sh
EOF
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --url|--domain-url)
      [ "$#" -ge 2 ] || { echo -e "${RED}Error: $1 requires a value.${RESET}" >&2; exit 1; }
      DOMAIN_URL="$2"
      shift 2
      ;;
    --url=*|--domain-url=*)
      DOMAIN_URL="${1#*=}"
      shift
      ;;
    --version|--release)
      [ "$#" -ge 2 ] || { echo -e "${RED}Error: $1 requires a value.${RESET}" >&2; exit 1; }
      RELEASE_VERSION="$2"
      shift 2
      ;;
    --version=*|--release=*)
      RELEASE_VERSION="${1#*=}"
      shift
      ;;
    --repo)
      [ "$#" -ge 2 ] || { echo -e "${RED}Error: $1 requires a value.${RESET}" >&2; exit 1; }
      GITHUB_REPO="$2"
      shift 2
      ;;
    --repo=*)
      GITHUB_REPO="${1#*=}"
      shift
      ;;
    --nginx-conf|--nginx)
      [ "$#" -ge 2 ] || { echo -e "${RED}Error: $1 requires a value.${RESET}" >&2; exit 1; }
      NGINX_CONF="$2"
      shift 2
      ;;
    --nginx-conf=*|--nginx=*)
      NGINX_CONF="${1#*=}"
      shift
      ;;
    --host)
      [ "$#" -ge 2 ] || { echo -e "${RED}Error: $1 requires a value.${RESET}" >&2; exit 1; }
      BACKEND_HOST="$2"
      _ENV_BACKEND_HOST_SET=true
      shift 2
      ;;
    --host=*)
      BACKEND_HOST="${1#*=}"
      _ENV_BACKEND_HOST_SET=true
      shift
      ;;
    --port)
      [ "$#" -ge 2 ] || { echo -e "${RED}Error: $1 requires a value.${RESET}" >&2; exit 1; }
      BACKEND_PORT="$2"
      _ENV_BACKEND_PORT_SET=true
      shift 2
      ;;
    --port=*)
      BACKEND_PORT="${1#*=}"
      _ENV_BACKEND_PORT_SET=true
      shift
      ;;
    --create-nginx)
      CREATE_NGINX_CONF="true"
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo -e "${RED}Error: Unknown option '$1'.${RESET}" >&2
      echo "" >&2
      usage >&2
      exit 1
      ;;
  esac
done

# 1. Root check
if [ "$(id -u)" -ne 0 ]; then
  echo -e "${RED}${BOLD}Error: This deployment script must be run as root (or with sudo).${RESET}" >&2
  echo "Please run: sudo ./deploy.sh" >&2
  exit 1
fi

# Fall back to the URL saved by a previous deploy
if [ -z "${DOMAIN_URL}" ] && [ -f "${SAVED_BASE_URL_FILE}" ]; then
  DOMAIN_URL="$(tr -d '[:space:]' < "${SAVED_BASE_URL_FILE}")"
fi
if [ -z "${DOMAIN_URL}" ]; then
  echo -e "${RED}Error: No public URL given. Pass --url <url> or set DOMAIN_URL.${RESET}" >&2
  echo "Example: sudo ./deploy.sh --url https://example.com/shalimer" >&2
  exit 1
fi

# Validate backend port
if ! [[ "${BACKEND_PORT}" =~ ^[0-9]+$ ]] || [ "${BACKEND_PORT}" -lt 1 ] || [ "${BACKEND_PORT}" -gt 65535 ]; then
  echo -e "${RED}Error: Invalid BACKEND_PORT '${BACKEND_PORT}'. Must be 1..65535.${RESET}" >&2
  exit 1
fi

# Validate GitHub repository and release version
if ! [[ "${GITHUB_REPO}" =~ ^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$ ]]; then
  echo -e "${RED}Error: Invalid GITHUB_REPO '${GITHUB_REPO}'. Expected owner/name.${RESET}" >&2
  exit 1
fi

if [ "${RELEASE_VERSION}" != "latest" ] && [[ "${RELEASE_VERSION}" != v* ]]; then
  RELEASE_VERSION="v${RELEASE_VERSION}"
fi
if ! [[ "${RELEASE_VERSION}" =~ ^(latest|v[A-Za-z0-9._-]+)$ ]]; then
  echo -e "${RED}Error: Invalid release version '${RELEASE_VERSION}'. Use 'latest' or a tag like 'v0.9.0'.${RESET}" >&2
  exit 1
fi

if [ "${RELEASE_VERSION}" = "latest" ]; then
  RELEASE_BASE_URL="https://github.com/${GITHUB_REPO}/releases/latest/download"
  RAW_REF="main"
else
  RELEASE_BASE_URL="https://github.com/${GITHUB_REPO}/releases/download/${RELEASE_VERSION}"
  RAW_REF="${RELEASE_VERSION}"
fi

# Detect host OS and architecture
OS_NAME="$(uname -s)"
if [ "${OS_NAME}" != "Linux" ]; then
  echo -e "${RED}Error: Unsupported OS '${OS_NAME}'. GitHub release binaries target Linux only.${RESET}" >&2
  exit 1
fi

HOST_ARCH="$(uname -m)"
case "${HOST_ARCH}" in
  x86_64|amd64)
    TARGET_ARCH="linux-x64"
    ;;
  aarch64|arm64)
    TARGET_ARCH="linux-arm64"
    ;;
  *)
    echo -e "${RED}Error: Unsupported architecture '${HOST_ARCH}'. Supported: x86_64 (amd64), aarch64 (arm64).${RESET}" >&2
    exit 1
    ;;
esac
ASSET_NAME="shalimer-backend-${TARGET_ARCH}"

# Ensure required tools are installed before mutating the host
for cmd in curl python3 openssl systemctl; do
  if ! command -v "${cmd}" >/dev/null 2>&1; then
    echo -e "${RED}Error: Required command '${cmd}' not found.${RESET}" >&2
    exit 1
  fi
done
if ! command -v sha256sum >/dev/null 2>&1 && ! command -v shasum >/dev/null 2>&1; then
  echo -e "${RED}Error: Neither 'sha256sum' nor 'shasum' found; cannot verify release checksum.${RESET}" >&2
  exit 1
fi

# Parse and validate DOMAIN_URL
URL_INFO="$(python3 - "${DOMAIN_URL}" <<'PYEOF'
import re
import sys
from urllib.parse import urlparse

raw = sys.argv[1].strip()
if not raw:
    print("Error: DOMAIN_URL cannot be empty.", file=sys.stderr)
    sys.exit(1)

if "://" not in raw:
    raw = "https://" + raw

parsed = urlparse(raw)
if parsed.scheme not in ("http", "https"):
    print(f"Error: Unsupported URL scheme '{parsed.scheme}'. Use http or https.", file=sys.stderr)
    sys.exit(1)

if not parsed.hostname:
    print(f"Error: Invalid DOMAIN_URL '{sys.argv[1]}' (missing hostname).", file=sys.stderr)
    sys.exit(1)

if parsed.username or parsed.password:
    print("Error: DOMAIN_URL must not include credentials.", file=sys.stderr)
    sys.exit(1)

if parsed.params or parsed.query or parsed.fragment:
    print("Error: DOMAIN_URL must not contain path params, query parameters, or fragments.", file=sys.stderr)
    sys.exit(1)

if any(c.isspace() or c in ";{}\n\r" for c in parsed.netloc + parsed.path):
    print("Error: DOMAIN_URL contains invalid characters.", file=sys.stderr)
    sys.exit(1)

path = parsed.path.rstrip("/")
if path:
    path = re.sub(r"/+", "/", path).rstrip("/")
    if path and not path.startswith("/"):
        path = "/" + path

public_url = f"{parsed.scheme}://{parsed.netloc}{path}"
print(parsed.scheme)
print(parsed.hostname)
print(parsed.netloc)
print(path)
print(public_url)
PYEOF
)"

mapfile -t PARSED_URL <<< "${URL_INFO}"
URL_SCHEME="${PARSED_URL[0]}"
DOMAIN_HOST="${PARSED_URL[1]}"
DOMAIN_NETLOC="${PARSED_URL[2]}"
URL_PATH="${PARSED_URL[3]}"
PUBLIC_URL="${PARSED_URL[4]}"

# Resolve target Nginx configuration file up front
RESOLVED_NGINX_CONF=""
NEEDS_CREATE_NGINX="false"
SYMLINK_TARGET=""

plan_new_nginx_conf() {
  local name="$1"
  if [ -d "/etc/nginx/sites-available" ] && [ -d "/etc/nginx/sites-enabled" ]; then
    RESOLVED_NGINX_CONF="/etc/nginx/sites-available/${name}"
    SYMLINK_TARGET="/etc/nginx/sites-enabled/${name}"
    NEEDS_CREATE_NGINX="true"
    return 0
  elif [ -d "/etc/nginx/conf.d" ]; then
    if [[ "${name}" == *.conf ]]; then
      RESOLVED_NGINX_CONF="/etc/nginx/conf.d/${name}"
    else
      RESOLVED_NGINX_CONF="/etc/nginx/conf.d/${name}.conf"
    fi
    NEEDS_CREATE_NGINX="true"
    return 0
  fi
  echo -e "${RED}Error: Neither /etc/nginx/sites-available nor /etc/nginx/conf.d exists; specify a full path for --nginx-conf.${RESET}" >&2
  return 1
}

resolve_nginx_config() {
  local candidates=()

  if [ -n "${NGINX_CONF}" ]; then
    if [[ "${NGINX_CONF}" == */* ]]; then
      if [ -f "${NGINX_CONF}" ]; then
        RESOLVED_NGINX_CONF="${NGINX_CONF}"
        return 0
      fi
      if [ "${CREATE_NGINX_CONF}" = "true" ]; then
        RESOLVED_NGINX_CONF="${NGINX_CONF}"
        NEEDS_CREATE_NGINX="true"
        if [[ "${NGINX_CONF}" == /etc/nginx/sites-available/* ]] && [ -d "/etc/nginx/sites-enabled" ]; then
          SYMLINK_TARGET="/etc/nginx/sites-enabled/$(basename "${NGINX_CONF}")"
        fi
        return 0
      fi
      echo -e "${RED}Error: Nginx config file not found at '${NGINX_CONF}'.${RESET}" >&2
      echo "Pass --create-nginx (or CREATE_NGINX_CONF=true) to create a new Nginx virtual host there." >&2
      return 1
    fi

    candidates=(
      "/etc/nginx/sites-enabled/${NGINX_CONF}"
      "/etc/nginx/sites-available/${NGINX_CONF}"
      "/etc/nginx/conf.d/${NGINX_CONF}"
      "${NGINX_CONF}"
    )
    for c in "${candidates[@]}"; do
      if [ -f "${c}" ]; then
        RESOLVED_NGINX_CONF="${c}"
        return 0
      fi
    done

    if [ "${CREATE_NGINX_CONF}" = "true" ]; then
      plan_new_nginx_conf "${NGINX_CONF}"
      return $?
    fi
  else
    candidates=(
      "/etc/nginx/sites-enabled/${DOMAIN_HOST}"
      "/etc/nginx/sites-enabled/${DOMAIN_HOST}.conf"
      "/etc/nginx/sites-available/${DOMAIN_HOST}"
      "/etc/nginx/sites-available/${DOMAIN_HOST}.conf"
      "/etc/nginx/conf.d/${DOMAIN_HOST}.conf"
    )
    for c in "${candidates[@]}"; do
      if [ -f "${c}" ]; then
        RESOLVED_NGINX_CONF="${c}"
        return 0
      fi
    done

    if [ "${CREATE_NGINX_CONF}" = "true" ]; then
      plan_new_nginx_conf "${DOMAIN_HOST}"
      return $?
    fi
  fi

  echo -e "${RED}Error: Could not find an Nginx config for '${DOMAIN_HOST}'.${RESET}" >&2
  echo "Checked:" >&2
  for c in "${candidates[@]}"; do
    echo "  - ${c}" >&2
  done
  echo "" >&2
  echo "Set NGINX_CONF=/path/to/your/nginx.conf (or pass --nginx-conf <path>)," >&2
  echo "or pass --create-nginx (CREATE_NGINX_CONF=true) to create a new Nginx virtual host." >&2
  return 1
}

resolve_nginx_config

echo -e "${BOLD}====================================================${RESET}"
echo -e "${BOLD}       Shalimer Backend Deployment Script           ${RESET}"
echo -e "${BOLD}====================================================${RESET}"
echo -e "Public URL   : ${CYAN}${PUBLIC_URL}${RESET}"
echo -e "Release      : ${CYAN}${GITHUB_REPO} (${RELEASE_VERSION}, ${TARGET_ARCH})${RESET}"
if [ "${NEEDS_CREATE_NGINX}" = "true" ]; then
  echo -e "Nginx Config : ${CYAN}${RESOLVED_NGINX_CONF}${RESET} ${YELLOW}(will create)${RESET}"
else
  echo -e "Nginx Config : ${CYAN}${RESOLVED_NGINX_CONF}${RESET}"
fi

TMP_DIR="$(mktemp -d)"
chmod 700 "${TMP_DIR}"

fetch_file() {
  local url="$1"
  local dest="$2"
  curl -fsSL --proto '=https' --tlsv1.2 \
    --retry 3 --retry-delay 2 --connect-timeout 15 --max-time 300 \
    -o "${dest}" "${url}"
}

verify_sha256() {
  local file_path="$1"
  local asset_name="$2"
  local sums_file="$3"

  local expected
  expected="$(awk -v asset="${asset_name}" '
    {
      f = $2
      sub(/^\.\//, "", f)
      sub(/^\*/, "", f)
      if (f == asset) { print tolower($1); count++ }
    }
    END { if (count != 1) exit 2 }
  ' "${sums_file}" || true)"

  if ! [[ "${expected}" =~ ^[a-f0-9]{64}$ ]]; then
    echo -e "${RED}Error: Could not find a valid SHA-256 entry for '${asset_name}' in SHA256SUMS.txt.${RESET}" >&2
    return 1
  fi

  local actual
  if command -v sha256sum >/dev/null 2>&1; then
    actual="$(sha256sum "${file_path}" | awk '{print tolower($1)}')"
  else
    actual="$(shasum -a 256 "${file_path}" | awk '{print tolower($1)}')"
  fi

  if [ "${actual}" != "${expected}" ]; then
    echo -e "${RED}Error: SHA-256 checksum mismatch for '${asset_name}'!${RESET}" >&2
    echo "  Expected: ${expected}" >&2
    echo "  Actual  : ${actual}" >&2
    return 1
  fi
}

resolve_repo_file() {
  local rel_path="$1"
  local dest_path="$2"
  if [ -n "${REPO_ROOT}" ] && [ -f "${REPO_ROOT}/${rel_path}" ]; then
    cp "${REPO_ROOT}/${rel_path}" "${dest_path}"
  else
    fetch_file "https://raw.githubusercontent.com/${GITHUB_REPO}/${RAW_REF}/${rel_path}" "${dest_path}"
  fi
  if [ ! -s "${dest_path}" ]; then
    echo -e "${RED}Error: Downloaded or copied '${rel_path}' is empty.${RESET}" >&2
    return 1
  fi
}

# 2. Download and verify prebuilt backend release binary
echo -e "\n${BOLD}[1/6] Downloading Shalimer backend binary (${RELEASE_VERSION}, ${TARGET_ARCH})...${RESET}"
DOWNLOADED_BIN="${TMP_DIR}/${ASSET_NAME}"
DOWNLOADED_SUMS="${TMP_DIR}/SHA256SUMS.txt"

echo -e "Fetching ${CYAN}${RELEASE_BASE_URL}/${ASSET_NAME}${RESET}"
fetch_file "${RELEASE_BASE_URL}/${ASSET_NAME}" "${DOWNLOADED_BIN}"
fetch_file "${RELEASE_BASE_URL}/SHA256SUMS.txt" "${DOWNLOADED_SUMS}"

verify_sha256 "${DOWNLOADED_BIN}" "${ASSET_NAME}" "${DOWNLOADED_SUMS}"
chmod 755 "${DOWNLOADED_BIN}"

DETECTED_BIN_VERSION="$("${DOWNLOADED_BIN}" --version 2>/dev/null || true)"
if [ -z "${DETECTED_BIN_VERSION}" ]; then
  echo -e "${RED}Error: Downloaded binary failed verification (--version).${RESET}" >&2
  exit 1
fi
echo -e "${GREEN}✓ Verified ${ASSET_NAME} (v${DETECTED_BIN_VERSION}, SHA-256 OK)${RESET}"

# Atomically install binary to /usr/local/bin
install -m 755 "${DOWNLOADED_BIN}" /usr/local/bin/shalimer-backend.tmp
mv -f /usr/local/bin/shalimer-backend.tmp /usr/local/bin/shalimer-backend
echo -e "${GREEN}✓ Installed /usr/local/bin/shalimer-backend${RESET}"

# Install token management CLI
TOKENS_SCRIPT_SRC="${TMP_DIR}/manage-tokens.sh"
resolve_repo_file "scripts/manage-tokens.sh" "${TOKENS_SCRIPT_SRC}"
install -m 755 "${TOKENS_SCRIPT_SRC}" /usr/local/bin/shalimer-tokens.tmp
mv -f /usr/local/bin/shalimer-tokens.tmp /usr/local/bin/shalimer-tokens
ln -sf /usr/local/bin/shalimer-tokens /usr/local/bin/shalimer-token
echo -e "${GREEN}✓ Installed /usr/local/bin/shalimer-tokens${RESET}"

# 4. System user and directories
echo -e "\n${BOLD}[2/6] Configuring service user and directories...${RESET}"
if ! id -u shalimer >/dev/null 2>&1; then
  useradd --system --no-create-home --shell /usr/sbin/nologin shalimer
  echo -e "${GREEN}✓ Created system user 'shalimer'${RESET}"
else
  echo -e "✓ System user 'shalimer' exists"
fi

mkdir -p /var/lib/shalimer
chown -R shalimer:shalimer /var/lib/shalimer
chmod 750 /var/lib/shalimer

mkdir -p /etc/shalimer
chown root:shalimer /etc/shalimer
chmod 750 /etc/shalimer

# 5. Environment configuration and tokens
echo -e "\n${BOLD}[3/6] Setting up environment configuration & tokens...${RESET}"
ENV_FILE="/etc/shalimer/shalimer.env"
DB_PATH="/var/lib/shalimer/todos.sqlite"
NEW_TOKEN_GENERATED=false

if [ ! -f "${ENV_FILE}" ]; then
  INITIAL_TOKEN=$(openssl rand -base64 32 | tr '+/' '-_' | tr -d '=')
  cat <<EOF > "${ENV_FILE}"
# Shalimer Backend Environment Configuration
HOST=${BACKEND_HOST}
PORT=${BACKEND_PORT}
DB_DATABASE=${DB_PATH}
APP_TOKENS="${INITIAL_TOKEN}"
EOF
  NEW_TOKEN_GENERATED=true
  echo -e "${GREEN}✓ Created new configuration at ${ENV_FILE}${RESET}"
else
  echo -e "✓ Keeping existing configuration at ${ENV_FILE}"
  # Sync HOST/PORT between ENV_FILE and deployment variables
  ENV_SYNC="$(python3 - "${ENV_FILE}" "${BACKEND_HOST}" "${BACKEND_PORT}" "${_ENV_BACKEND_HOST_SET}" "${_ENV_BACKEND_PORT_SET}" <<'PYEOF'
import re, sys

env_file, host_val, port_val, host_set, port_set = sys.argv[1:6]
with open(env_file, "r") as f:
    content = f.read()

def get_var(name):
    m = re.search(rf"^\s*{name}=[\"']?(.*?)[\"']?\s*$", content, re.MULTILINE)
    return m.group(1).strip() if m else ""

def set_var(text, name, value):
    m = re.search(rf"^\s*{name}=.*$", text, re.MULTILINE)
    line = f"{name}={value}"
    if m:
        return text[:m.start()] + line + text[m.end():]
    return text.rstrip() + "\n" + line + "\n"

updated = content
if host_set == "true":
    updated = set_var(updated, "HOST", host_val)
else:
    existing_host = get_var("HOST")
    if existing_host:
        host_val = existing_host

if port_set == "true":
    updated = set_var(updated, "PORT", port_val)
else:
    existing_port = get_var("PORT")
    if existing_port:
        port_val = existing_port

if updated != content:
    with open(env_file, "w") as f:
        f.write(updated)

db_path = get_var("DB_DATABASE") or "/var/lib/shalimer/todos.sqlite"
m = re.search(r"^\s*APP_TOKENS=[\"']?(.*?)[\"']?\s*$", updated, re.MULTILINE)
raw = m.group(1) if m else ""
tokens = [t.strip() for t in re.split(r"[\s,]+", raw) if t.strip()]

print(host_val)
print(port_val)
print(db_path)
print(",".join(tokens))
PYEOF
)"
  mapfile -t ENV_PARSED <<< "${ENV_SYNC}"
  BACKEND_HOST="${ENV_PARSED[0]}"
  BACKEND_PORT="${ENV_PARSED[1]}"
  DB_PATH="${ENV_PARSED[2]}"
  EXISTING_TOKENS="${ENV_PARSED[3]:-}"

  if [ -z "${EXISTING_TOKENS}" ]; then
    INITIAL_TOKEN=$(openssl rand -base64 32 | tr '+/' '-_' | tr -d '=')
    echo -e "${YELLOW}APP_TOKENS was empty. Generating an initial token...${RESET}"
    SHALIMER_ENV_FILE="${ENV_FILE}" /usr/local/bin/shalimer-tokens add "${INITIAL_TOKEN}"
    NEW_TOKEN_GENERATED=true
  fi
fi

chmod 640 "${ENV_FILE}"
chown root:shalimer "${ENV_FILE}"

# 6. Database migrations
echo -e "\n${BOLD}[4/6] Running database migrations...${RESET}"
sudo -u shalimer DB_DATABASE="${DB_PATH}" /usr/local/bin/shalimer-backend migrate
echo -e "${GREEN}✓ Database schema is up to date.${RESET}"

# 7. Systemd service setup
echo -e "\n${BOLD}[5/6] Configuring and starting systemd service...${RESET}"
SYSTEMD_UNIT_SRC="${TMP_DIR}/shalimer.service"
resolve_repo_file "systemd/shalimer.service" "${SYSTEMD_UNIT_SRC}"
install -m 644 "${SYSTEMD_UNIT_SRC}" /etc/systemd/system/shalimer.service
systemctl daemon-reload
systemctl enable shalimer.service
systemctl restart shalimer.service

# Verify service is running
sleep 1
if ! systemctl is-active --quiet shalimer.service; then
  echo -e "${RED}Error: shalimer.service failed to start!${RESET}" >&2
  echo -e "${YELLOW}Recent service logs:${RESET}"
  journalctl -u shalimer.service -n 25 --no-pager
  exit 1
fi
echo -e "${GREEN}✓ shalimer.service is active and running.${RESET}"

# 8. Nginx reverse proxy configuration
echo -e "\n${BOLD}[6/6] Updating Nginx configuration for ${DOMAIN_NETLOC}${URL_PATH:-/}...${RESET}"

# Clean up any misplaced backups in sites-enabled (nginx.conf loads /etc/nginx/sites-enabled/*)
rm -f /etc/nginx/sites-enabled/*.bak* /etc/nginx/sites-enabled/*~ 2>/dev/null || true

CREATED_NGINX_FILE=""
CREATED_NGINX_SYMLINK=""
BACKUP_FILE=""

if [ "${NEEDS_CREATE_NGINX}" = "true" ]; then
  mkdir -p "$(dirname "${RESOLVED_NGINX_CONF}")"
  {
    echo "server {"
    echo "    listen 80;"
    if [ -f /proc/net/if_inet6 ]; then
      echo "    listen [::]:80;"
    fi
    echo "    server_name ${DOMAIN_HOST};"
    echo "}"
  } > "${RESOLVED_NGINX_CONF}"
  CREATED_NGINX_FILE="${RESOLVED_NGINX_CONF}"
  echo -e "${GREEN}✓ Created new Nginx config at ${CYAN}${RESOLVED_NGINX_CONF}${RESET}"

  if [ -n "${SYMLINK_TARGET}" ] && [ ! -e "${SYMLINK_TARGET}" ]; then
    ln -s "${RESOLVED_NGINX_CONF}" "${SYMLINK_TARGET}"
    CREATED_NGINX_SYMLINK="${SYMLINK_TARGET}"
    echo -e "${GREEN}✓ Enabled site via symlink ${CYAN}${SYMLINK_TARGET}${RESET}"
  fi
  REAL_NGINX_CONF="$(readlink -f "${RESOLVED_NGINX_CONF}")"
else
  REAL_NGINX_CONF="$(readlink -f "${RESOLVED_NGINX_CONF}")"
  BACKUP_DIR="/var/backups/shalimer-nginx"
  mkdir -p "${BACKUP_DIR}"
  NGINX_CONF_BASENAME="$(basename "${REAL_NGINX_CONF}")"
  BACKUP_FILE="${BACKUP_DIR}/${NGINX_CONF_BASENAME}.bak.$(date +%Y%m%d_%H%M%S)"
  cp "${REAL_NGINX_CONF}" "${BACKUP_FILE}"
  echo -e "Backed up existing Nginx config to ${CYAN}${BACKUP_FILE}${RESET}"
fi

# Update Nginx config via Python
python3 - "${REAL_NGINX_CONF}" "${URL_PATH}" "${BACKEND_HOST}" "${BACKEND_PORT}" "${DOMAIN_HOST}" "${URL_SCHEME}" <<'PYEOF'
import re
import sys
from dataclasses import dataclass, field


@dataclass
class Token:
    kind: str  # WORD, STRING, LBRACE, RBRACE, SEMI
    text: str
    start: int
    end: int


@dataclass
class Block:
    header: list
    header_start: int
    open_brace: int
    close_brace: int
    depth: int
    directives: list = field(default_factory=list)
    children: list = field(default_factory=list)


def tokenize_nginx(text: str) -> list[Token]:
    tokens: list[Token] = []
    n = len(text)
    i = 0
    while i < n:
        ch = text[i]
        if ch.isspace():
            i += 1
            continue
        if ch == "#":
            nl = text.find("\n", i)
            i = n if nl == -1 else nl + 1
            continue
        if ch in ("'", '"'):
            quote = ch
            start = i
            i += 1
            while i < n:
                if text[i] == "\\":
                    i += 2
                    continue
                if text[i] == quote:
                    i += 1
                    break
                i += 1
            tokens.append(Token("STRING", text[start:i], start, i))
            continue
        if ch == "{":
            tokens.append(Token("LBRACE", ch, i, i + 1))
            i += 1
            continue
        if ch == "}":
            tokens.append(Token("RBRACE", ch, i, i + 1))
            i += 1
            continue
        if ch == ";":
            tokens.append(Token("SEMI", ch, i, i + 1))
            i += 1
            continue

        start = i
        while i < n:
            c = text[i]
            if c.isspace() or c in ("{", "}", ";", "#", "'", '"'):
                break
            if c == "\\" and i + 1 < n:
                i += 2
                continue
            if c == "$" and i + 1 < n and text[i + 1] == "{":
                i += 2
                while i < n and text[i] != "}":
                    i += 1
                if i < n:
                    i += 1
                continue
            i += 1
        tokens.append(Token("WORD", text[start:i], start, i))
    return tokens


def parse_blocks(tokens: list[Token]) -> list[Block]:
    all_blocks: list[Block] = []
    stack: list[Block] = []
    stmt: list[Token] = []

    for tok in tokens:
        if tok.kind == "LBRACE":
            header_start = stmt[0].start if stmt else tok.start
            blk = Block(
                header=stmt,
                header_start=header_start,
                open_brace=tok.start,
                close_brace=-1,
                depth=len(stack),
            )
            stack.append(blk)
            stmt = []
        elif tok.kind == "SEMI":
            if stack and stmt:
                stack[-1].directives.append(stmt)
            stmt = []
        elif tok.kind == "RBRACE":
            if stack:
                blk = stack.pop()
                blk.close_brace = tok.start
                all_blocks.append(blk)
                if stack:
                    stack[-1].children.append(blk)
            stmt = []
        else:
            stmt.append(tok)

    return all_blocks


def match_server_name(pattern: str, host: str) -> int:
    p = pattern.strip("'\"").lower()
    h = host.lower()
    if p == h:
        return 100
    if p.startswith("*.") and (h == p[2:] or h.endswith("." + p[2:])):
        return 60
    if p.startswith(".") and (h == p[1:] or h.endswith(p)):
        return 60
    if p == "_":
        return 10
    return 0


def is_redirect_only(srv: Block) -> bool:
    has_redirect = any(
        len(d) >= 2 and d[0].text == "return" and d[1].text in ("301", "302", "307", "308")
        for d in srv.directives
    )
    if not has_redirect:
        for child in srv.children:
            if child.header and child.header[0].text == "if":
                if any(
                    len(d) >= 2 and d[0].text == "return" and d[1].text in ("301", "302", "307", "308")
                    for d in child.directives
                ):
                    has_redirect = True
    has_app_location = any(
        child.header
        and child.header[0].text == "location"
        and any(
            d and d[0].text in ("proxy_pass", "root", "alias", "try_files", "fastcgi_pass", "uwsgi_pass")
            for d in child.directives
        )
        for child in srv.children
    )
    return has_redirect and not has_app_location


def choose_server(blocks: list[Block], host: str, scheme: str) -> Block:
    servers = [
        b for b in blocks
        if len(b.header) == 1 and b.header[0].text == "server" and b.depth in (0, 1)
    ]
    if not servers:
        return None

    def score(srv: Block) -> tuple:
        name_score = 0
        has_ssl = False
        for d in srv.directives:
            if d[0].text == "server_name":
                for arg in d[1:]:
                    name_score = max(name_score, match_server_name(arg.text, host))
            elif d[0].text == "listen":
                if any(arg.text == "ssl" for arg in d[1:]):
                    has_ssl = True
        scheme_score = 20 if ((scheme == "https" and has_ssl) or (scheme == "http" and not has_ssl)) else 0
        redirect_penalty = -50 if is_redirect_only(srv) else 0
        return (name_score + scheme_score + redirect_penalty, -srv.header_start)

    return max(servers, key=score)


def line_indent_at(text: str, pos: int) -> str:
    line_start = text.rfind("\n", 0, pos) + 1
    ws = []
    for ch in text[line_start:pos]:
        if ch in (" ", "\t"):
            ws.append(ch)
        else:
            break
    return "".join(ws)


def detect_inner_indent(text: str, srv: Block) -> str:
    candidates = []
    for d in srv.directives:
        if d:
            candidates.append(d[0].start)
    for c in srv.children:
        candidates.append(c.header_start)
    if candidates:
        pos = min(candidates)
        line_start = text.rfind("\n", 0, pos) + 1
        prefix = text[line_start:pos]
        if prefix and all(ch in (" ", "\t") for ch in prefix):
            return prefix
    return line_indent_at(text, srv.header_start) + "    "


def make_block(indent: str, url_path: str, backend_host: str, backend_port: str) -> str:
    sub = indent + "    "
    loc_header = f"location ^~ {url_path}/ {{" if url_path else "location / {"
    proxy_uri = f"http://{backend_host}:{backend_port}/;" if url_path else f"http://{backend_host}:{backend_port};"
    lines = [
        f"{indent}# BEGIN SHALIMER BACKEND",
        f"{indent}{loc_header}",
        f"{sub}proxy_pass {proxy_uri}",
        f"{sub}proxy_http_version 1.1;",
        f"{sub}proxy_set_header Host $host;",
        f"{sub}proxy_set_header X-Real-IP $remote_addr;",
        f"{sub}proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;",
        f"{sub}proxy_set_header X-Forwarded-Proto $scheme;",
        f'{sub}proxy_set_header Connection "";',
        "",
        f"{sub}# SSE streaming support (disable buffering)",
        f"{sub}proxy_buffering off;",
        f"{sub}proxy_cache off;",
        f"{sub}proxy_read_timeout 24h;",
        f"{sub}proxy_send_timeout 24h;",
        f"{sub}chunked_transfer_encoding on;",
        f"{indent}}}",
    ]
    if url_path:
        lines += [
            "",
            f"{indent}location = {url_path} {{",
            f"{sub}return 301 {url_path}/;",
            f"{indent}}}",
        ]
    lines.append(f"{indent}# END SHALIMER BACKEND")
    return "\n".join(lines)


def span_for_block(text: str, blk: Block) -> tuple[int, int]:
    line_start = text.rfind("\n", 0, blk.header_start) + 1
    start = line_start if text[line_start:blk.header_start].strip() == "" else blk.header_start
    end = blk.close_brace + 1
    return start, end


def root_locations_in(srv: Block) -> list[Block]:
    return [
        c for c in srv.children
        if len(c.header) == 2 and c.header[0].text == "location" and c.header[1].text == "/"
    ]


def main() -> None:
    nginx_file, url_path, backend_host, backend_port, domain_host, url_scheme = sys.argv[1:7]

    with open(nginx_file, "r") as f:
        content = f.read()

    if "# BEGIN SHALIMER BACKEND" in content:
        marker_re = re.compile(
            r"^([ \t]*)# BEGIN SHALIMER BACKEND.*?# END SHALIMER BACKEND[ \t]*",
            re.MULTILINE | re.DOTALL,
        )
        m = marker_re.search(content)
        if not m:
            print(
                f"Error: Found '# BEGIN SHALIMER BACKEND' without matching '# END SHALIMER BACKEND' in {nginx_file}",
                file=sys.stderr,
            )
            sys.exit(1)

        indent = m.group(1)
        block = make_block(indent, url_path, backend_host, backend_port)
        new_content = content[:m.start()] + block + content[m.end():]

        # If switching an existing server block to root (/), remove any leftover
        # unmanaged 'location /' in that same server block so nginx -t won't fail.
        if not url_path:
            marker_pos = m.start()
            blocks = parse_blocks(tokenize_nginx(new_content))
            servers = [
                b for b in blocks
                if len(b.header) == 1 and b.header[0].text == "server" and b.depth in (0, 1)
                and b.open_brace <= marker_pos <= b.close_brace
            ]
            if servers:
                m2 = marker_re.search(new_content)
                unmanaged = [
                    loc for loc in root_locations_in(servers[0])
                    if not (m2.start() <= loc.header_start <= m2.end())
                ]
                for loc in reversed(unmanaged):
                    s, e = span_for_block(new_content, loc)
                    # Consume trailing blank lines after removed duplicate block
                    while e < len(new_content) and new_content[e] == "\n":
                        e += 1
                    new_content = new_content[:s] + new_content[e:]
                    print(
                        f"Notice: Removed conflicting unmanaged 'location /' block in {nginx_file} for root deployment."
                    )
    else:
        blocks = parse_blocks(tokenize_nginx(content))
        srv = choose_server(blocks, domain_host, url_scheme)
        if srv is None:
            print(f"Error: Could not identify server block in {nginx_file}", file=sys.stderr)
            sys.exit(1)

        indent = detect_inner_indent(content, srv)
        block = make_block(indent, url_path, backend_host, backend_port)
        root_locs = root_locations_in(srv)

        if not url_path and root_locs:
            # Root deployment replaces existing location / block(s) in the target server block
            new_content = content
            for loc in reversed(root_locs[1:]):
                s, e = span_for_block(new_content, loc)
                while e < len(new_content) and new_content[e] == "\n":
                    e += 1
                new_content = new_content[:s] + new_content[e:]
            s, e = span_for_block(new_content, root_locs[0])
            new_content = new_content[:s] + block + new_content[e:]
            print(
                f"Notice: Replaced existing 'location /' block in {nginx_file} for root deployment."
            )
        elif url_path and root_locs:
            # Subpath deployment inserts right before existing location /
            s, _ = span_for_block(content, root_locs[0])
            new_content = content[:s] + block + "\n\n" + content[s:]
        else:
            # Insert before the closing brace of the chosen server block
            close_idx = srv.close_brace
            line_start = content.rfind("\n", 0, close_idx) + 1
            if line_start > srv.open_brace and content[line_start:close_idx].strip() == "":
                prefix = content[:line_start]
                suffix = content[line_start:]
                sep = "" if prefix.endswith("\n\n") else ("\n" if prefix.endswith("\n") else "\n\n")
                new_content = prefix + sep + block + "\n" + suffix
            else:
                new_content = content[:close_idx] + "\n" + block + "\n" + content[close_idx:]

    with open(nginx_file, "w") as f:
        f.write(new_content)


if __name__ == "__main__":
    main()
PYEOF

# Test Nginx syntax
NGINX_BIN="/usr/sbin/nginx"
if ! command -v nginx >/dev/null 2>&1 && [ -x /usr/sbin/nginx ]; then
  NGINX_BIN="/usr/sbin/nginx"
else
  NGINX_BIN="$(command -v nginx || echo /usr/sbin/nginx)"
fi

echo -e "Testing Nginx syntax..."
if ! "${NGINX_BIN}" -t >/dev/null 2>&1; then
  echo -e "${RED}Nginx syntax test failed! Restoring previous state...${RESET}" >&2
  if [ -n "${BACKUP_FILE}" ] && [ -f "${BACKUP_FILE}" ]; then
    cp "${BACKUP_FILE}" "${REAL_NGINX_CONF}"
  else
    [ -n "${CREATED_NGINX_SYMLINK}" ] && rm -f "${CREATED_NGINX_SYMLINK}"
    [ -n "${CREATED_NGINX_FILE}" ] && rm -f "${CREATED_NGINX_FILE}"
  fi
  "${NGINX_BIN}" -t
  exit 1
fi

echo -e "${GREEN}✓ Nginx syntax test passed.${RESET}"
systemctl reload nginx
echo -e "${GREEN}✓ Nginx reloaded.${RESET}"

if [[ "${REAL_NGINX_CONF}" == /etc/nginx/sites-available/* ]] && [ -d /etc/nginx/sites-enabled ]; then
  ENABLED_FOUND=false
  for f in /etc/nginx/sites-enabled/*; do
    [ -e "$f" ] || continue
    if [ "$(readlink -f "$f")" = "${REAL_NGINX_CONF}" ]; then
      ENABLED_FOUND=true
      break
    fi
  done
  if [ "${ENABLED_FOUND}" = "false" ]; then
    echo -e "${YELLOW}Warning: ${REAL_NGINX_CONF} is not enabled in /etc/nginx/sites-enabled/.${RESET}"
    echo -e "${YELLOW}Run: sudo ln -s ${REAL_NGINX_CONF} /etc/nginx/sites-enabled/$(basename "${REAL_NGINX_CONF}") && sudo systemctl reload nginx${RESET}"
  fi
fi

# Persist deployed public URL for shalimer-tokens
BASE_URL_FILE="${SAVED_BASE_URL_FILE}"
printf '%s\n' "${PUBLIC_URL}" > "${BASE_URL_FILE}"
chmod 640 "${BASE_URL_FILE}"
chown root:shalimer "${BASE_URL_FILE}"

# 9. Health check verification
echo -e "\n${BOLD}Verifying deployment...${RESET}"
LOCAL_STATUS="$(curl -s --connect-timeout 5 --max-time 10 "http://${BACKEND_HOST}:${BACKEND_PORT}/up" || true)"
if [ "${LOCAL_STATUS}" = "OK" ]; then
  echo -e "${GREEN}✓ Local backend (${BACKEND_HOST}:${BACKEND_PORT}/up): OK${RESET}"
else
  echo -e "${YELLOW}Warning: Local backend health check returned: '${LOCAL_STATUS}'${RESET}"
fi

REMOTE_STATUS="$(curl -s -k --connect-timeout 5 --max-time 10 "${PUBLIC_URL}/up" || true)"
if [ "${REMOTE_STATUS}" = "OK" ]; then
  echo -e "${GREEN}✓ Public URL (${PUBLIC_URL}/up): OK${RESET}"
else
  echo -e "${YELLOW}Notice: Public URL check returned: '${REMOTE_STATUS}' (DNS, TLS, or Cloudflare may need a moment)${RESET}"
fi

CORS_STATUS="$(curl -s -k --connect-timeout 5 --max-time 10 -o /dev/null -w "%{http_code}" -X OPTIONS "${PUBLIC_URL}/api/todos" -H "Origin: https://localhost" -H "Access-Control-Request-Method: GET" -H "Access-Control-Request-Headers: authorization" || true)"
if [ "${CORS_STATUS}" = "204" ]; then
  echo -e "${GREEN}✓ Mobile/Web CORS preflight (OPTIONS /api/todos): 204 OK${RESET}"
else
  echo -e "${YELLOW}Notice: CORS preflight returned: '${CORS_STATUS}'${RESET}"
fi

# 10. Summary
echo -e "\n${BOLD}====================================================${RESET}"
echo -e "${GREEN}${BOLD}     🎉 Shalimer Backend Deployed Successfully!     ${RESET}"
echo -e "${BOLD}====================================================${RESET}"
echo -e "  • Public Base URL : ${CYAN}${PUBLIC_URL}${RESET}"
echo -e "  • Release         : ${CYAN}${GITHUB_REPO} (${RELEASE_VERSION}, v${DETECTED_BIN_VERSION}, ${TARGET_ARCH})${RESET}"
echo -e "  • Nginx Config    : ${CYAN}${REAL_NGINX_CONF}${RESET}"
echo -e "  • Local Upstream  : http://${BACKEND_HOST}:${BACKEND_PORT}"
echo -e "  • Database        : ${DB_PATH}"
echo -e "  • Service         : shalimer.service (systemd)"
echo -e "  • Environment     : /etc/shalimer/shalimer.env"
echo ""
echo -e "${BOLD}Active Access Tokens:${RESET}"
SHALIMER_BASE_URL="${PUBLIC_URL}" /usr/local/bin/shalimer-tokens list
echo ""
echo -e "${BOLD}Token Management Commands:${RESET}"
echo -e "  List tokens   : ${CYAN}sudo shalimer-tokens list${RESET}"
echo -e "  Add new token : ${CYAN}sudo shalimer-tokens add [token]${RESET}"
echo -e "  Revoke token  : ${CYAN}sudo shalimer-tokens revoke <index|token>${RESET}"
echo -e "  Generate token: ${CYAN}shalimer-tokens generate [count]${RESET}"
echo ""
echo -e "${BOLD}View Service Logs:${RESET}"
echo -e "  ${CYAN}journalctl -u shalimer.service -f${RESET}"
echo -e "${BOLD}====================================================${RESET}"
