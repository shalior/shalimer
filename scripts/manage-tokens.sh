#!/usr/bin/env bash
#
# Shalimer Token Management Tool
# Manage access tokens for Shalimer Backend service.
#
set -euo pipefail

ENV_FILE="${SHALIMER_ENV_FILE:-/etc/shalimer/shalimer.env}"
BASE_URL_FILE="${SHALIMER_BASE_URL_FILE:-$(dirname "${ENV_FILE}")/base-url}"
SERVICE_NAME="shalimer.service"
if [ -n "${SHALIMER_BASE_URL:-}" ]; then
  BASE_URL="${SHALIMER_BASE_URL%/}"
elif [ -f "${BASE_URL_FILE}" ]; then
  BASE_URL="$(tr -d '[:space:]' < "${BASE_URL_FILE}")"
  BASE_URL="${BASE_URL%/}"
fi
BASE_URL="${BASE_URL:-https://your-server.example.com}"

# Colors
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

usage() {
  cat <<EOF
${BOLD}Shalimer Token Manager${RESET}

Usage:
  $(basename "$0") list                   List all active access tokens
  $(basename "$0") add [token]            Add a token (generates one if omitted)
  $(basename "$0") revoke <token|index>   Revoke a token by value or list index
  $(basename "$0") generate [count]       Generate random tokens without saving
  $(basename "$0") help                   Show this help message

Options:
  SHALIMER_ENV_FILE   Path to env file (default: /etc/shalimer/shalimer.env)
  SHALIMER_BASE_URL   Public base URL shown in setup instructions (default: from /etc/shalimer/base-url)

Examples:
  sudo shalimer-tokens list
  sudo shalimer-tokens add
  sudo shalimer-tokens add "my-custom-token-12345"
  sudo shalimer-tokens revoke 1
  sudo shalimer-tokens revoke "old-token-value"
  shalimer-tokens generate 3
EOF
}

require_root() {
  # Require root when modifying system /etc paths or when file/dir is not writable
  if [ "$(id -u)" -ne 0 ]; then
    if [[ "${ENV_FILE}" == /etc/* ]] || { [ -e "${ENV_FILE}" ] && [ ! -w "${ENV_FILE}" ]; } || { [ ! -e "${ENV_FILE}" ] && [ ! -w "$(dirname "${ENV_FILE}")" ]; }; then
      echo -e "${RED}Error: Modifying ${ENV_FILE} requires root/sudo privileges.${RESET}" >&2
      echo "Please run: sudo $0 $*" >&2
      exit 1
    fi
  fi
}

ensure_env_file() {
  if [ ! -f "${ENV_FILE}" ]; then
    require_root
    mkdir -p "$(dirname "${ENV_FILE}")"
    cat <<EOF > "${ENV_FILE}"
# Shalimer Backend Environment Configuration
HOST=127.0.0.1
PORT=8000
DB_DATABASE=/var/lib/shalimer/todos.sqlite
APP_TOKENS=
EOF
    chmod 640 "${ENV_FILE}"
    if id -u shalimer >/dev/null 2>&1; then
      chown root:shalimer "${ENV_FILE}"
    fi
  fi
}

generate_token() {
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -base64 32 | tr '+/' '-_' | tr -d '='
  else
    python3 -c "import secrets; print(secrets.token_urlsafe(32))"
  fi
}

restart_service_if_active() {
  if command -v systemctl >/dev/null 2>&1; then
    if systemctl is-active --quiet "${SERVICE_NAME}" 2>/dev/null; then
      echo -e "${CYAN}Reloading ${SERVICE_NAME} to apply token changes...${RESET}"
      systemctl restart "${SERVICE_NAME}"
      echo -e "${GREEN}✓ ${SERVICE_NAME} restarted successfully.${RESET}"
    fi
  fi
}

cmd_list() {
  if [ ! -f "${ENV_FILE}" ]; then
    echo -e "${YELLOW}Notice: Config file ${ENV_FILE} does not exist yet.${RESET}"
    echo "Run 'sudo $(basename "$0") add' to create it and generate your first token."
    return 0
  fi

  python3 - "${ENV_FILE}" "${BASE_URL}" "${BOLD}" "${GREEN}" "${CYAN}" "${YELLOW}" "${RESET}" <<'PYEOF'
import os, sys, re

env_file = sys.argv[1]
base_url = sys.argv[2]
bold = sys.argv[3]
green = sys.argv[4]
cyan = sys.argv[5]
yellow = sys.argv[6]
reset = sys.argv[7]

if not os.path.exists(env_file):
    print(f"{yellow}Config file {env_file} not found.{reset}")
    sys.exit(0)

with open(env_file, "r") as f:
    content = f.read()

m = re.search(r"^\s*APP_TOKENS=[\"']?(.*?)[\"']?\s*$", content, re.MULTILINE)
raw = m.group(1) if m else ""
tokens = [t.strip() for t in re.split(r"[\s,]+", raw) if t.strip()]

print(f"{bold}Active Shalimer Access Tokens:{reset} ({len(tokens)} total)")
print("-" * 64)
if not tokens:
    print(f"{yellow}No tokens found! Backend will reject requests until a token is added.{reset}")
    print(f"Run 'sudo shalimer-tokens add' to generate one.")
else:
    for idx, t in enumerate(tokens, 1):
        print(f"  [{idx}] {green}{t}{reset}")

print("-" * 64)
print(f"{bold}Client Setup Instructions:{reset}")
print(f"  • Base URL : {cyan}{base_url}{reset}")
print(f"  • Token    : Choose one of the tokens above")
print()
print(f"{bold}Test via curl:{reset}")
if tokens:
    print(f"  curl -k -H \"Authorization: Bearer {tokens[0]}\" {base_url}/api/todos")
else:
    print(f"  curl -k {base_url}/up")
PYEOF
}

cmd_add() {
  require_root
  ensure_env_file

  local token="${1:-}"
  if [ -z "${token}" ]; then
    token="$(generate_token)"
  fi

  # Validate token contains no whitespace or commas
  if [[ "${token}" =~ [[:space:],] ]]; then
    echo -e "${RED}Error: Token cannot contain whitespace or commas.${RESET}" >&2
    exit 1
  fi

  python3 - "${ENV_FILE}" "${token}" "${GREEN}" "${YELLOW}" "${RESET}" <<'PYEOF'
import sys, re

env_file = sys.argv[1]
new_token = sys.argv[2]
green = sys.argv[3]
yellow = sys.argv[4]
reset = sys.argv[5]

with open(env_file, "r") as f:
    content = f.read()

m = re.search(r"^\s*APP_TOKENS=[\"']?(.*?)[\"']?\s*$", content, re.MULTILINE)
raw = m.group(1) if m else ""
tokens = [t.strip() for t in re.split(r"[\s,]+", raw) if t.strip()]

if new_token in tokens:
    print(f"{yellow}Token already exists in {env_file}.{reset}")
else:
    tokens.append(new_token)
    token_str = ",".join(tokens)
    new_line = f'APP_TOKENS="{token_str}"'
    if m:
        new_content = content[:m.start()] + new_line + content[m.end():]
    else:
        new_content = content.rstrip() + "\n" + new_line + "\n"
    with open(env_file, "w") as f:
        f.write(new_content)
    print(f"{green}✓ Token added successfully.{reset}")
PYEOF

  restart_service_if_active

  echo ""
  echo -e "${BOLD}New Access Token:${RESET} ${GREEN}${token}${RESET}"
  echo -e "Base URL: ${CYAN}${BASE_URL}${RESET}"
}

cmd_revoke() {
  require_root
  ensure_env_file

  local target="${1:-}"
  if [ -z "${target}" ]; then
    echo -e "${RED}Error: Missing token or index to revoke.${RESET}" >&2
    echo "Usage: $(basename "$0") revoke <token|index>" >&2
    exit 1
  fi

  python3 - "${ENV_FILE}" "${target}" "${GREEN}" "${YELLOW}" "${RED}" "${RESET}" <<'PYEOF'
import sys, re

env_file = sys.argv[1]
target = sys.argv[2]
green = sys.argv[3]
yellow = sys.argv[4]
red = sys.argv[5]
reset = sys.argv[6]

with open(env_file, "r") as f:
    content = f.read()

m = re.search(r"^\s*APP_TOKENS=[\"']?(.*?)[\"']?\s*$", content, re.MULTILINE)
raw = m.group(1) if m else ""
tokens = [t.strip() for t in re.split(r"[\s,]+", raw) if t.strip()]

token_to_remove = None
if target.isdigit():
    idx = int(target)
    if 1 <= idx <= len(tokens):
        token_to_remove = tokens[idx - 1]
    else:
        print(f"{red}Error: Invalid index '{target}'. Total tokens: {len(tokens)}.{reset}", file=sys.stderr)
        sys.exit(1)
else:
    if target in tokens:
        token_to_remove = target
    else:
        print(f"{red}Error: Token '{target}' not found in {env_file}.{reset}", file=sys.stderr)
        sys.exit(1)

tokens = [t for t in tokens if t != token_to_remove]
token_str = ",".join(tokens)
new_line = f'APP_TOKENS="{token_str}"'
if m:
    new_content = content[:m.start()] + new_line + content[m.end():]
else:
    new_content = content.rstrip() + "\n" + new_line + "\n"

with open(env_file, "w") as f:
    f.write(new_content)

print(f"{green}✓ Successfully revoked token: {token_to_remove}{reset}")
if not tokens:
    print(f"{yellow}Warning: APP_TOKENS is now empty. The backend will refuse requests until a new token is added.{reset}")
PYEOF

  restart_service_if_active
}

cmd_generate() {
  local count="${1:-1}"
  if ! [[ "${count}" =~ ^[0-9]+$ ]] || [ "${count}" -lt 1 ]; then
    echo -e "${RED}Error: count must be a positive integer.${RESET}" >&2
    exit 1
  fi

  echo -e "${BOLD}Generated ${count} random token(s):${RESET}"
  for ((i = 1; i <= count; i++)); do
    echo "  $i: $(generate_token)"
  done
  echo ""
  echo "To add one to your backend, run: sudo $(basename "$0") add <token>"
}

# Main command dispatch
ACTION="${1:-list}"
case "${ACTION}" in
  list|ls)
    cmd_list
    ;;
  add)
    shift || true
    cmd_add "${1:-}"
    ;;
  revoke|remove|rm|delete)
    shift || true
    cmd_revoke "${1:-}"
    ;;
  generate|gen)
    shift || true
    cmd_generate "${1:-1}"
    ;;
  help|--help|-h)
    usage
    ;;
  *)
    echo -e "${RED}Unknown command: ${ACTION}${RESET}" >&2
    usage
    exit 1
    ;;
esac
