#!/usr/bin/env bash
set -euo pipefail

MODE="${1:-setup}"
if [[ "$MODE" != "setup" && "$MODE" != "release" ]]; then
  echo "Usage: $0 [setup|release]" >&2
  exit 2
fi
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
WEIQI_DEV_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
WEIQI_WORKSPACE="$(cd "$WEIQI_DEV_DIR/../" && pwd)"
export WEIQI_WORKSPACE
export WEIQI_UID="$(id -u)"
export WEIQI_GID="${WEIQI_GID:-$(id -g "$(id -un)")}"
STATE_DIR="${HOME}/.config/weiqi-dev"
RELEASE_DIR="$STATE_DIR/release-signing"
OPS_DIR="${WEIQI_OPS_DIR:-$HOME/weiqi-code/weiqi-ops}"
OPS_CONFIG_DIR="$OPS_DIR/config"
mkdir -p "$STATE_DIR" "$RELEASE_DIR"
chmod 0700 "$STATE_DIR" "$RELEASE_DIR"

# Copy existing release secrets out of the legacy ops checkout once. The
# container only receives read-only mounts; credentials never enter the image.
export WEIQI_RELEASE_ENV="${WEIQI_RELEASE_ENV:-$STATE_DIR/release.env}"
mkdir -p "$(dirname "$WEIQI_RELEASE_ENV")"
if [[ ! -f "$WEIQI_RELEASE_ENV" ]]; then
  if [[ -f "$OPS_DIR/.env" ]]; then
    install -m 0600 "$OPS_DIR/.env" "$WEIQI_RELEASE_ENV"
  else
    : > "$WEIQI_RELEASE_ENV"
    chmod 0600 "$WEIQI_RELEASE_ENV"
  fi
fi
export WEIQI_RELEASE_SIGNING_DIR="${WEIQI_RELEASE_SIGNING_DIR:-$RELEASE_DIR}"
mkdir -p "$WEIQI_RELEASE_SIGNING_DIR"
chmod 0700 "$WEIQI_RELEASE_SIGNING_DIR"
if [[ ! -f "$WEIQI_RELEASE_SIGNING_DIR/release.keystore" && -f "$OPS_CONFIG_DIR/release.keystore" ]]; then
  install -m 0600 "$OPS_CONFIG_DIR/release.keystore" "$WEIQI_RELEASE_SIGNING_DIR/release.keystore"
fi
if [[ ! -f "$WEIQI_RELEASE_SIGNING_DIR/keystore.properties" && -f "$OPS_CONFIG_DIR/keystore.properties" ]]; then
  install -m 0600 "$OPS_CONFIG_DIR/keystore.properties" "$WEIQI_RELEASE_SIGNING_DIR/keystore.properties"
fi
export WEIQI_WORKER_DIR="${WEIQI_WORKER_DIR:-$HOME/weiqi-code/weiqi-bot-worker}"
if [[ ! -d "$WEIQI_WORKER_DIR" ]]; then
  echo "Cloudflare bot worker source is missing: $WEIQI_WORKER_DIR" >&2
  echo "Set WEIQI_WORKER_DIR to the existing weiqi-bot-worker checkout." >&2
  exit 1
fi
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
docker_info_value() {
  printf '%s\n' "$DOCKER_INFO" | sed -n "s/^[[:space:]]*${1}: //p" | head -n 1
}
HTTP_PROXY="${HTTP_PROXY:-$(docker_info_value 'HTTP Proxy')}"
HTTPS_PROXY="${HTTPS_PROXY:-$(docker_info_value 'HTTPS Proxy')}"
NO_PROXY="${NO_PROXY:-$(docker_info_value 'No Proxy')}"
NO_PROXY="${NO_PROXY:-localhost,127.0.0.1}"
export HTTP_PROXY HTTPS_PROXY NO_PROXY
export http_proxy="$HTTP_PROXY" https_proxy="$HTTPS_PROXY" no_proxy="$NO_PROXY"

if [[ -n "$(git -C "$WEIQI_DEV_DIR" status --porcelain)" ]]; then
  if [[ "$MODE" == "release" ]]; then
    echo "weiqi-dev has local changes; using the current local environment definition."
  else
    echo "weiqi-dev has local changes; refusing to auto-update the environment definition." >&2
    echo "Commit or intentionally keep the changes, then run setup again." >&2
    exit 1
  fi
else
  git -c credential.helper="store --file=$WEIQI_GIT_CREDENTIALS" -C "$WEIQI_DEV_DIR" pull --ff-only
fi

COMPOSE=(docker compose --project-name weiqi-dev --project-directory "$SCRIPT_DIR" -f "$SCRIPT_DIR/compose.yaml")
"${COMPOSE[@]}" build dev
"${COMPOSE[@]}" up -d dev
"${COMPOSE[@]}" exec -T dev weiqi init
if [[ "$MODE" == "release" ]]; then
  "${COMPOSE[@]}" exec -T dev weiqi release
else
  "${COMPOSE[@]}" exec -T dev weiqi update
  "${COMPOSE[@]}" exec -T dev weiqi install
  "${COMPOSE[@]}" exec -T dev weiqi doctor
  echo
  echo 'WeiQi development container is ready.'
  echo 'Enter it with: docker exec -it weiqi-dev weiqi shell'
  echo 'Check projects with: docker exec -it weiqi-dev weiqi status'
fi
