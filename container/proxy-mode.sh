#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
CONTAINER_DIR="$SCRIPT_DIR"
WEIQI_DEV_DIR="$(cd "$CONTAINER_DIR/.." && pwd)"
WEIQI_WORKSPACE="${WEIQI_WORKSPACE:-$(cd "$WEIQI_DEV_DIR/.." && pwd)}"
WEIQI_WORKSPACE="$(cd "$WEIQI_WORKSPACE" && pwd)"
STATE_DIR="${HOME}/.config/weiqi-dev"

usage() {
  cat <<'HELP'
Switch the weiqi-dev container's runtime network mode.

Usage:
  bash container/proxy-mode.sh on   # requires WEIQI_PROXY in this host shell
  bash container/proxy-mode.sh off  # remove all container proxy settings

This recreates only the dev container. It does not build images or run setup.
HELP
}

mode="${1:-}"
case "$mode" in
  on)
    [[ -n "${WEIQI_PROXY:-}" ]] || {
      echo "WEIQI_PROXY is required for proxy mode." >&2
      echo 'Example: WEIQI_PROXY="http://127.0.0.1:1080" bash container/proxy-mode.sh on' >&2
      exit 2
    }
    ;;
  off)
    unset WEIQI_PROXY
    ;;
  *)
    usage >&2
    exit 2
    ;;
esac
[[ $# -eq 1 ]] || { usage >&2; exit 2; }

for tool in docker python3; do
  command -v "$tool" >/dev/null 2>&1 || { echo "Required host tool missing: $tool" >&2; exit 1; }
done
docker compose version >/dev/null 2>&1 || { echo "Docker Compose plugin is required." >&2; exit 1; }
docker info >/dev/null 2>&1 || { echo "Docker daemon is unavailable or current user lacks permission." >&2; exit 1; }

source "$CONTAINER_DIR/lib/proxy.sh"
weiqi_proxy_init

export WEIQI_WORKSPACE
export WEIQI_UID="$(id -u)"
export WEIQI_GID="${WEIQI_GID:-$(id -g)}"

WEIQI_RELEASE_SIGNING_DIR="${WEIQI_RELEASE_SIGNING_DIR:-${HOME}/.config/weiqi-dev/release-signing}"
[[ -s "$WEIQI_RELEASE_SIGNING_DIR/keystore.properties" && -s "$WEIQI_RELEASE_SIGNING_DIR/release.keystore" ]] || {
  echo "Android release signing files are missing from $WEIQI_RELEASE_SIGNING_DIR." >&2
  exit 1
}
export WEIQI_RELEASE_SIGNING_DIR

mkdir -p "$STATE_DIR"
chmod 0700 "$STATE_DIR"
WEIQI_CLOUDFLARE_ENV_FILE="${WEIQI_CLOUDFLARE_ENV_FILE:-$STATE_DIR/.env}"
[[ -f "$WEIQI_CLOUDFLARE_ENV_FILE" ]] || {
  echo "Cloudflare/R2 env file is missing: $WEIQI_CLOUDFLARE_ENV_FILE" >&2
  exit 1
}
export WEIQI_CLOUDFLARE_ENV_FILE

EMPTY_FILE="$STATE_DIR/empty"
if [[ ! -e "$EMPTY_FILE" ]]; then
  : > "$EMPTY_FILE"
  chmod 0600 "$EMPTY_FILE"
fi
export WEIQI_GITCONFIG="${WEIQI_GITCONFIG:-$HOME/.gitconfig}"
[[ -f "$WEIQI_GITCONFIG" ]] || export WEIQI_GITCONFIG="$EMPTY_FILE"
WEIQI_GIT_CREDENTIALS="${WEIQI_GIT_CREDENTIALS:-$HOME/.git-credentials}"
[[ -s "$WEIQI_GIT_CREDENTIALS" ]] || {
  echo "GitHub credentials file is missing or empty: $WEIQI_GIT_CREDENTIALS" >&2
  exit 1
}
export WEIQI_GIT_CREDENTIALS

COMPOSE=(docker compose --project-name weiqi-dev --project-directory "$CONTAINER_DIR" -f "$CONTAINER_DIR/compose.yaml")
"${COMPOSE[@]}" config --quiet

if [[ "$mode" == "on" ]]; then
  echo "Switching weiqi-dev container to proxy mode: $WEIQI_PROXY"
else
  echo "Switching weiqi-dev container to direct mode (all proxy variables cleared)"
fi

# --no-build guarantees this operation never rebuilds the toolchain image.
# --force-recreate guarantees Docker discards the old Config.Env instead of
# merely restarting a container that still carries stale proxy values.
"${COMPOSE[@]}" up -d --no-build --force-recreate dev

for attempt in {1..30}; do
  if [[ "$(docker inspect -f '{{.State.Running}}' weiqi-dev 2>/dev/null || true)" == "true" ]]; then
    break
  fi
  sleep 1
done
[[ "$(docker inspect -f '{{.State.Running}}' weiqi-dev 2>/dev/null || true)" == "true" ]] || {
  echo "weiqi-dev container did not become ready." >&2
  exit 1
}

if [[ "$mode" == "off" ]]; then
  remaining="$(docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' weiqi-dev | grep -Ei '^(http_proxy|https_proxy|all_proxy|no_proxy|java_tool_options|node_use_env_proxy)=.+' || true)"
  [[ -z "$remaining" ]] || {
    echo "Unexpected proxy-related environment remains in the recreated container:" >&2
    printf '%s\n' "$remaining" >&2
    exit 1
  }
fi

echo "Container recreated successfully. Agent supervisor starts automatically."
echo "Check Agent connection: docker exec weiqi-dev tail -n 30 /opt/weiqi-home/.config/weiqi-dev/agent.log"
