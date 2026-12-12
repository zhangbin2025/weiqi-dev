#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
source "$SCRIPT_DIR/lib/proxy.sh"
weiqi_proxy_init
command -v docker >/dev/null 2>&1 || { echo "Install Docker Engine and Compose first (see container/INSTALL.md)." >&2; exit 1; }
weiqi_configure_docker_proxy
docker run --rm hello-world
WORKSPACE="${WEIQI_WORKSPACE:-$HOME/weiqi-build}"
mkdir -p "$WORKSPACE"
if [[ ! -d "$WORKSPACE/weiqi-dev/.git" ]]; then
  git clone https://github.com/zhangbin2025/weiqi-dev.git "$WORKSPACE/weiqi-dev"
fi
exec "$WORKSPACE/weiqi-dev/container/setup.sh"
