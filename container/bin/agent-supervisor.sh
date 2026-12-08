#!/usr/bin/env bash
set -u

ROOT="$(cd -- "$(dirname -- "\${BASH_SOURCE[0]}")/../.." && pwd)"
STATE_DIR="\${HOME}/.config/weiqi-dev"
CONFIG="$STATE_DIR/agent.json"
AGENT_ENTRY="$ROOT/apps/agent/dist/index.js"

mkdir -p "$STATE_DIR"
[[ -s "$CONFIG" ]] || exit 0

exec 9>"$STATE_DIR/agent-supervisor.lock"
flock -n 9 || exit 0

stopping=0
child=""
stop_agent() {
  stopping=1
  if [[ -n "$child" ]]; then
    kill "$child" 2>/dev/null || true
    wait "$child" 2>/dev/null || true
    child=""
  fi
}
trap stop_agent TERM INT

while [[ "$stopping" -eq 0 && -s "$CONFIG" ]]; do
  node "$AGENT_ENTRY" "$CONFIG" 9>&- &
  child=$!
  wait "$child"
  status=$?
  child=""
  [[ "$stopping" -eq 0 ]] || break
  printf '[agent-supervisor] Agent exited (status=%s); restarting in 5 seconds\n' "$status"
  sleep 5 &
  child=$!
  wait "$child" || true
  child=""
done
