#!/usr/bin/env bash
set -euo pipefail

weiqi_proxy_init() {
  if [[ -n "${WEIQI_PROXY:-}" ]]; then
    case "$WEIQI_PROXY" in
      http://*) ;;
      *)
        echo "WEIQI_PROXY must be an unauthenticated http:// proxy URL." >&2
        return 1
        ;;
    esac
    export HTTP_PROXY="$WEIQI_PROXY" HTTPS_PROXY="$WEIQI_PROXY" ALL_PROXY="$WEIQI_PROXY"
    export http_proxy="$WEIQI_PROXY" https_proxy="$WEIQI_PROXY" all_proxy="$WEIQI_PROXY"
    NO_PROXY="${NO_PROXY:-localhost,127.0.0.1}"
    export NO_PROXY no_proxy="$NO_PROXY"

    # WEIQI_PROXY is the only proxy source. Do not inherit stale JVM options.
    local java_proxy_options
    java_proxy_options="$(python3 - "$WEIQI_PROXY" "$NO_PROXY" <<'PY'
from urllib.parse import urlsplit
import sys

proxy = urlsplit(sys.argv[1])
if proxy.scheme != "http" or not proxy.hostname:
    raise SystemExit("WEIQI_PROXY must be an http:// proxy URL")
if proxy.username is not None or proxy.password is not None:
    raise SystemExit("Authenticated proxy URLs are not supported by the Java/Gradle toolchain")
port = proxy.port or 80
host = proxy.hostname
no_proxy = "|".join(item.strip() for item in sys.argv[2].split(",") if item.strip())
options = [
    "-Dhttp.proxyHost=" + host,
    "-Dhttp.proxyPort=" + str(port),
    "-Dhttps.proxyHost=" + host,
    "-Dhttps.proxyPort=" + str(port),
]
if no_proxy:
    options.append("-Dhttp.nonProxyHosts=" + no_proxy)
print(" ".join(options))
PY
)"
    export JAVA_TOOL_OPTIONS="$java_proxy_options"
  else
    # No WEIQI_PROXY means direct networking: discard inherited proxy state.
    unset HTTP_PROXY HTTPS_PROXY ALL_PROXY http_proxy https_proxy all_proxy
    unset NO_PROXY no_proxy JAVA_TOOL_OPTIONS NODE_USE_ENV_PROXY
  fi
}

weiqi_configure_docker_proxy() {
  local dropin="/etc/systemd/system/docker.service.d/99-weiqi-dev-proxy.conf"
  local tmp attempt

  if [[ -n "${WEIQI_PROXY:-}" ]]; then
    tmp="$(mktemp)"
    chmod 600 "$tmp"
    python3 - "$tmp" <<'PY'
import os
import sys

proxy = os.environ["WEIQI_PROXY"]
no_proxy = os.environ.get("NO_PROXY", "localhost,127.0.0.1")

def quote(value):
    return value.replace("%", "%%").replace("\\", "\\\\").replace('"', '\\"')

with open(sys.argv[1], "w", encoding="utf-8") as output:
    output.write("[Service]\n")
    for key, value in (
        ("HTTP_PROXY", proxy),
        ("HTTPS_PROXY", proxy),
        ("ALL_PROXY", proxy),
        ("NO_PROXY", no_proxy),
        ("http_proxy", proxy),
        ("https_proxy", proxy),
        ("all_proxy", proxy),
        ("no_proxy", no_proxy),
    ):
        output.write('Environment="' + key + "=" + quote(value) + '"\n')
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
    docker info >/dev/null 2>&1 && return 0
    sleep 1
  done
  echo "Docker daemon did not become ready." >&2
  return 1
}
