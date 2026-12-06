#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
WEIQI_DEV_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
WEIQI_WORKSPACE="$(cd "$WEIQI_DEV_DIR/../" && pwd)"
export WEIQI_WORKSPACE
export WEIQI_UID="$(id -u)"
export WEIQI_GID="$(id -g)"
STATE_DIR="${HOME}/.config/weiqi-dev"
mkdir -p "$STATE_DIR"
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
if ! docker info >/dev/null 2>&1; then
  echo 'Docker Engine is installed but its daemon is unavailable or the current user lacks permission.' >&2
  exit 1
fi

if [[ -n "$(git -C "$WEIQI_DEV_DIR" status --porcelain)" ]]; then
  echo "weiqi-dev has local changes; refusing to auto-update the environment definition." >&2
  echo "Commit or intentionally keep the changes, then run setup again." >&2
  exit 1
fi
git -C "$WEIQI_DEV_DIR" pull --ff-only

COMPOSE=(docker compose --project-name weiqi-dev --project-directory "$SCRIPT_DIR" -f "$SCRIPT_DIR/compose.yaml")
"${COMPOSE[@]}" build dev
"${COMPOSE[@]}" up -d dev
"${COMPOSE[@]}" exec -T dev weiqi init
"${COMPOSE[@]}" exec -T dev weiqi update
"${COMPOSE[@]}" exec -T dev weiqi install
"${COMPOSE[@]}" exec -T dev weiqi doctor

echo
echo 'WeiQi development container is ready.'
echo 'Enter it with: docker exec -it weiqi-dev weiqi shell'
echo 'Check projects with: docker exec -it weiqi-dev weiqi status'
