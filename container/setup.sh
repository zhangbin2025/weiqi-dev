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

WEIQI_GIT_ONLY_PROXY="${WEIQI_GIT_ONLY_PROXY:-0}"
if [[ "$WEIQI_GIT_ONLY_PROXY" != "0" && "$WEIQI_GIT_ONLY_PROXY" != "1" ]]; then
  echo "WEIQI_GIT_ONLY_PROXY must be 0 or 1." >&2
  exit 2
fi

# In Git-only mode the host and container use different routes to the same
# SSH-forwarded proxy: the host uses loopback, while the container uses the
# Docker bridge gateway forwarding port.
WEIQI_HOST_GIT_PROXY="${WEIQI_HOST_GIT_PROXY:-${HTTPS_PROXY:-$HTTP_PROXY}}"
WEIQI_CONTAINER_GIT_PROXY="${WEIQI_CONTAINER_GIT_PROXY:-http://172.18.0.1:1081}"

if [[ -n "$(git -C "$WEIQI_DEV_DIR" status --porcelain)" ]]; then
  if [[ "$MODE" == "release" ]]; then
    echo "weiqi-dev has local changes; using the current local environment definition."
  else
    echo "weiqi-dev has local changes; refusing to auto-update the environment definition." >&2
    echo "Commit or intentionally keep the changes, then run setup again." >&2
    exit 1
  fi
else
  if [[ "$WEIQI_GIT_ONLY_PROXY" == "1" ]]; then
    if [[ -z "$WEIQI_HOST_GIT_PROXY" ]]; then
      echo "Git-only proxy mode requires WEIQI_HOST_GIT_PROXY or HTTP(S)_PROXY." >&2
      exit 1
    fi
    git -c http.proxy="$WEIQI_HOST_GIT_PROXY" -c credential.helper="store --file=$WEIQI_GIT_CREDENTIALS" -C "$WEIQI_DEV_DIR" pull --ff-only
  else
    git -c credential.helper="store --file=$WEIQI_GIT_CREDENTIALS" -C "$WEIQI_DEV_DIR" pull --ff-only
  fi
fi

if [[ "$WEIQI_GIT_ONLY_PROXY" == "1" ]]; then
  if [[ -z "$WEIQI_CONTAINER_GIT_PROXY" ]]; then
    echo "Git-only proxy mode requires WEIQI_CONTAINER_GIT_PROXY." >&2
    exit 1
  fi
  export WEIQI_GIT_PROXY="$WEIQI_CONTAINER_GIT_PROXY"
  export WEIQI_GIT_CONFIG_COUNT=3
  unset HTTP_PROXY HTTPS_PROXY NO_PROXY http_proxy https_proxy no_proxy ALL_PROXY all_proxy
  echo "Git-only proxy mode: host Git uses $WEIQI_HOST_GIT_PROXY; container Git uses $WEIQI_CONTAINER_GIT_PROXY; Docker build and other container traffic connect directly."
else
  export WEIQI_GIT_CONFIG_COUNT=2
  export WEIQI_GIT_PROXY=""
fi

COMPOSE=(docker compose --project-name weiqi-dev --project-directory "$SCRIPT_DIR" -f "$SCRIPT_DIR/compose.yaml")

# The minimal Ubuntu build image has no CA bundle before APT installs
# ca-certificates. Stage the host trust bundle temporarily for the initial
# HTTPS APT bootstrap; it is a public CA bundle, not a credential or private key.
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
