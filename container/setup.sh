#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
WEIQI_DEV_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
WEIQI_WORKSPACE="$(cd "$WEIQI_DEV_DIR/../" && pwd)"
export WEIQI_WORKSPACE
export WEIQI_UID="$(id -u)"
export WEIQI_GID="${WEIQI_GID:-$(id -g "$(id -un)")}"
WEIQI_RELEASE_SIGNING_DIR="${WEIQI_RELEASE_SIGNING_DIR:-${HOME}/.config/weiqi-dev/release-signing}"
if [[ ! -s "$WEIQI_RELEASE_SIGNING_DIR/keystore.properties" || ! -s "$WEIQI_RELEASE_SIGNING_DIR/release.keystore" ]]; then
  echo "Android release signing files are missing from $WEIQI_RELEASE_SIGNING_DIR." >&2
  exit 1
fi
export WEIQI_RELEASE_SIGNING_DIR
STATE_DIR="${HOME}/.config/weiqi-dev"
mkdir -p "$STATE_DIR"
chmod 0700 "$STATE_DIR"

# Consolidate only Cloudflare/R2 credentials from existing project env files.
# Existing shared values win; project-specific variables are never copied.
WEIQI_CLOUDFLARE_ENV_FILE="${WEIQI_CLOUDFLARE_ENV_FILE:-$STATE_DIR/.env}"
export WEIQI_CLOUDFLARE_ENV_FILE
python3 - "$WEIQI_CLOUDFLARE_ENV_FILE" "$WEIQI_WORKSPACE" <<'PY'
import os
import re
import sys
from pathlib import Path

target = Path(sys.argv[1]).expanduser()
workspace = Path(sys.argv[2])
allowed = {
    "CLOUDFLARE_API_TOKEN",
    "CLOUDFLARE_ACCOUNT_ID",
    "R2_ACCESS_KEY_ID",
    "R2_SECRET_ACCESS_KEY",
    "R2_ACCOUNT_ID",
}

def parse(path):
    values = {}
    if not path.is_file():
        return values
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("export "):
            line = line[7:].lstrip()
        if "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in ("'", '"'):
            value = value[1:-1]
        if key in allowed and value:
            values[key] = value
    return values

if target.is_symlink():
    raise SystemExit("Refusing symlink for Cloudflare env file: {}".format(target))
target.parent.mkdir(parents=True, exist_ok=True)
original = target.read_text(encoding="utf-8") if target.exists() else (
    "# Shared Cloudflare API and R2 credentials. Keep this file outside Git.\n"
)
merged = parse(target)
sources = [
    workspace / "weiqi-llm" / ".env",
    workspace / "weiqi-proxy" / ".env",
    workspace / "weiqi-bot" / ".env",
]
added = {}
for source in sources:
    for key, value in parse(source).items():
        if not merged.get(key):
            merged[key] = value
            added[key] = value

lines = original.splitlines()
present = set()
for index, line in enumerate(lines):
    match = re.match(r"^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=", line)
    if not match:
        continue
    key = match.group(1)
    present.add(key)
    if key in added:
        current = line.split("=", 1)[1].strip().strip("\"'") if "=" in line else ""
        if not current:
            lines[index] = "{}={}".format(key, added[key])
for key in sorted(added):
    if key not in present:
        lines.append("{}={}".format(key, added[key]))
fd = os.open(str(target), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
with os.fdopen(fd, "w", encoding="utf-8") as output:
    output.write("\n".join(lines).rstrip() + "\n")
os.chmod(str(target), 0o600)
if added:
    print("Migrated shared credentials:", ", ".join(sorted(added)))
else:
    print("No new credential values needed migration.")
print("Shared credential keys:", ", ".join(sorted(merged)) if merged else "(none)")
PY
chmod 0600 "$WEIQI_CLOUDFLARE_ENV_FILE"
EMPTY_FILE="$STATE_DIR/empty"
: > "$EMPTY_FILE"
chmod 0600 "$EMPTY_FILE"
export WEIQI_GITCONFIG="${HOME}/.gitconfig"
[[ -f "$WEIQI_GITCONFIG" ]] || export WEIQI_GITCONFIG="$EMPTY_FILE"
if [[ -z "${WEIQI_GIT_CREDENTIALS:-}" ]]; then
  export WEIQI_GIT_CREDENTIALS="${HOME}/.git-credentials"
fi
if [[ ! -s "$WEIQI_GIT_CREDENTIALS" ]] || ! grep -q "github.com" "$WEIQI_GIT_CREDENTIALS"; then
  echo "GitHub credentials are required for the private weiqi-llm repository." >&2
  echo "Configure ~/.git-credentials or set WEIQI_GIT_CREDENTIALS to a credential file." >&2
  exit 1
fi

if ! command -v docker >/dev/null 2>&1; then
  echo 'Docker Engine is not installed. Install Docker Engine and the Compose plugin first:' >&2
  echo 'https://docs.docker.com/engine/install/ubuntu/' >&2
  exit 1
fi
if ! docker compose version >/dev/null 2>&1; then
  echo 'Docker Compose plugin is missing. Install docker-compose-plugin first.' >&2
  exit 1
fi
DOCKER_INFO="$(docker info 2>&1)" || {
  echo 'Docker Engine is installed but its daemon is unavailable or the current user lacks permission.' >&2
  printf '%s\n' "$DOCKER_INFO" >&2
  exit 1
}
# Discover the gateway of this Compose project's Docker network instead
# of assuming a fixed 172.x address. The host-side forwarder listens on that
# gateway at port 1081; WEIQI_CONTAINER_PROXY remains an explicit override.
WEIQI_PROJECT_NETWORK="$(docker network ls -q --filter label=com.docker.compose.project=weiqi-dev | head -n 1)"
if [[ -n "$WEIQI_PROJECT_NETWORK" ]]; then
  WEIQI_DOCKER_GATEWAY="$(docker network inspect "$WEIQI_PROJECT_NETWORK" --format '{{(index .IPAM.Config 0).Gateway}}')"
else
  WEIQI_DOCKER_GATEWAY="$(docker network inspect bridge --format '{{(index .IPAM.Config 0).Gateway}}')"
fi
if [[ -z "$WEIQI_DOCKER_GATEWAY" || "$WEIQI_DOCKER_GATEWAY" == "<no value>" ]]; then
  echo "Unable to discover the Docker bridge gateway." >&2
  exit 1
fi
WEIQI_CONTAINER_PROXY="${WEIQI_CONTAINER_PROXY:-http://$WEIQI_DOCKER_GATEWAY:1081}"
export WEIQI_CONTAINER_PROXY
WEIQI_HOST_GIT_PROXY="${WEIQI_HOST_GIT_PROXY:-${HTTPS_PROXY:-${HTTP_PROXY:-http://127.0.0.1:1080}}}"
NO_PROXY="${NO_PROXY:-localhost,127.0.0.1}"
HTTP_PROXY="$WEIQI_CONTAINER_PROXY"
HTTPS_PROXY="$WEIQI_CONTAINER_PROXY"
ALL_PROXY="$WEIQI_CONTAINER_PROXY"
export HTTP_PROXY HTTPS_PROXY ALL_PROXY NO_PROXY
export http_proxy="$HTTP_PROXY" https_proxy="$HTTPS_PROXY" all_proxy="$ALL_PROXY" no_proxy="$NO_PROXY"

if ! command -v curl >/dev/null 2>&1 || ! curl -fsS --connect-timeout 5 --max-time 15 \
  --proxy "$WEIQI_CONTAINER_PROXY" -o /dev/null https://github.com; then
  echo "Container proxy is not reachable at $WEIQI_CONTAINER_PROXY." >&2
  echo "Check the host TCP forwarder on the discovered Docker gateway, or set WEIQI_CONTAINER_PROXY explicitly." >&2
  exit 1
fi

if [[ -n "$(git -C "$WEIQI_DEV_DIR" status --porcelain)" ]]; then
  echo "weiqi-dev has local changes; refusing to auto-update the environment definition." >&2
  echo "Commit or intentionally keep the changes, then run setup again." >&2
  exit 1
fi
if [[ -n "$WEIQI_HOST_GIT_PROXY" ]]; then
  git -c http.proxy="$WEIQI_HOST_GIT_PROXY" -c credential.helper="store --file=$WEIQI_GIT_CREDENTIALS" -C "$WEIQI_DEV_DIR" pull --ff-only
else
  git -c credential.helper="store --file=$WEIQI_GIT_CREDENTIALS" -C "$WEIQI_DEV_DIR" pull --ff-only
fi

export WEIQI_GIT_CONFIG_COUNT=2
echo "Container and Docker build network traffic uses $WEIQI_CONTAINER_PROXY (NO_PROXY=$NO_PROXY)."

COMPOSE=(docker compose --project-name weiqi-dev --project-directory "$SCRIPT_DIR" -f "$SCRIPT_DIR/compose.yaml")

# Stage the host's public CA bundle for the initial HTTPS APT bootstrap.
BUILD_CA_DIR="$SCRIPT_DIR/.build-bootstrap"
if [[ -e "$BUILD_CA_DIR" ]]; then
  echo "Temporary build directory already exists: $BUILD_CA_DIR" >&2
  echo "Inspect it before removing it, then rerun setup." >&2
  exit 1
fi
HOST_CA_BUNDLE="${WEIQI_HOST_CA_BUNDLE:-/etc/ssl/certs/ca-certificates.crt}"
if [[ ! -s "$HOST_CA_BUNDLE" ]]; then
  echo "Host CA bundle is missing or empty: $HOST_CA_BUNDLE" >&2
  exit 1
fi
mkdir -m 0700 "$BUILD_CA_DIR"
trap 'rm -rf -- "$BUILD_CA_DIR"' EXIT
install -m 0644 "$HOST_CA_BUNDLE" "$BUILD_CA_DIR/ca-certificates.crt"

"${COMPOSE[@]}" build dev
"${COMPOSE[@]}" up -d dev
"${COMPOSE[@]}" exec -T dev weiqi init
"${COMPOSE[@]}" exec -T dev weiqi update
"${COMPOSE[@]}" exec -T dev weiqi doctor

echo
echo 'WeiQi development container is ready.'
echo 'Enter it with: docker exec -it weiqi-dev weiqi shell'
echo 'Check projects with: docker exec -it weiqi-dev weiqi status'
echo 'Install dependencies and build each project using its own documented commands.'
