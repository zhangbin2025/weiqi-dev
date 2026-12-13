#!/usr/bin/env bash
set -euo pipefail

# This script is normally piped directly into bash, so it must not depend on
# BASH_SOURCE paths or files from the repository before cloning it.
if [[ -n "${WEIQI_PROXY:-}" ]]; then
  case "$WEIQI_PROXY" in
    http://*) ;;
    *) echo "WEIQI_PROXY must be an unauthenticated http:// proxy URL." >&2; exit 1 ;;
  esac
  export HTTP_PROXY="$WEIQI_PROXY" HTTPS_PROXY="$WEIQI_PROXY" ALL_PROXY="$WEIQI_PROXY"
  export http_proxy="$WEIQI_PROXY" https_proxy="$WEIQI_PROXY" all_proxy="$WEIQI_PROXY"
  NO_PROXY="${NO_PROXY:-localhost,127.0.0.1}"
  export NO_PROXY no_proxy="$NO_PROXY"
else
  # Do not let proxy variables inherited from the host affect a direct run.
  unset HTTP_PROXY HTTPS_PROXY ALL_PROXY http_proxy https_proxy all_proxy
  unset JAVA_TOOL_OPTIONS NODE_USE_ENV_PROXY
fi

for tool in docker python3 sudo git; do
  command -v "$tool" >/dev/null 2>&1 || {
    echo "Required host tool missing: $tool (see container/INSTALL.md)." >&2
    exit 1
  }
done

# Configure only the Docker proxy drop-in owned by weiqi-dev.
dropin="/etc/systemd/system/docker.service.d/99-weiqi-dev-proxy.conf"
if [[ -n "${WEIQI_PROXY:-}" ]]; then
  tmp="$(mktemp)"
  chmod 600 "$tmp"
  python3 - "$tmp" <<'PY'
import os, sys
proxy = os.environ["WEIQI_PROXY"]
no_proxy = os.environ.get("NO_PROXY", "localhost,127.0.0.1")
def quote(value):
    return value.replace("%", "%%").replace("\\", "\\\\").replace('"', '\\"')
with open(sys.argv[1], "w", encoding="utf-8") as f:
    f.write("[Service]\n")
    for key, value in (
        ("HTTP_PROXY", proxy), ("HTTPS_PROXY", proxy), ("ALL_PROXY", proxy),
        ("NO_PROXY", no_proxy), ("http_proxy", proxy), ("https_proxy", proxy),
        ("all_proxy", proxy), ("no_proxy", no_proxy),
    ):
        f.write('Environment="' + key + "=" + quote(value) + '"\n')
PY
  if ! sudo cmp -s "$tmp" "$dropin" 2>/dev/null; then
    sudo install -d -m 0755 /etc/systemd/system/docker.service.d
    sudo install -m 0600 "$tmp" "$dropin"
    sudo systemctl daemon-reload
    sudo systemctl restart docker
    echo "Docker daemon proxy configured."
  fi
  rm -f "$tmp"
elif sudo test -f "$dropin"; then
  sudo rm -f "$dropin"
  sudo systemctl daemon-reload
  sudo systemctl restart docker
  echo "Removed weiqi-dev managed Docker proxy configuration."
fi

for attempt in {1..30}; do
  if docker info >/dev/null 2>&1; then break; fi
  sleep 1
done
docker info >/dev/null 2>&1 || {
  echo "Docker daemon did not become ready." >&2
  exit 1
}

# Check registry access before downloading project sources.
docker run --rm hello-world

WORKSPACE="${WEIQI_WORKSPACE:-$HOME/weiqi-build}"
mkdir -p "$WORKSPACE"
if [[ ! -d "$WORKSPACE/weiqi-dev/.git" ]]; then
  git clone https://github.com/zhangbin2025/weiqi-dev.git "$WORKSPACE/weiqi-dev"
fi
exec "$WORKSPACE/weiqi-dev/container/setup.sh"
