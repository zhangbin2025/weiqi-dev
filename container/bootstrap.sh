#!/usr/bin/env bash
set -euo pipefail

WORKSPACE="${WEIQI_WORKSPACE:-$HOME/weiqi-build}"
mkdir -p "$WORKSPACE"
if [[ -d "$WORKSPACE/weiqi-dev/.git" ]]; then
  : # setup.sh performs the guarded fast-forward update
else
  git clone https://github.com/zhangbin2025/weiqi-dev.git "$WORKSPACE/weiqi-dev"
fi
exec "$WORKSPACE/weiqi-dev/container/setup.sh"
