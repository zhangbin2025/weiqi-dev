#!/usr/bin/env bash
# Load only Cloudflare API credentials before invoking Wrangler.
set -euo pipefail

if [[ $# -eq 0 ]]; then
  echo "Usage: with-cloudflare-env.sh <command> [args...]" >&2
  exit 2
fi

ENV_FILE="${WEIQI_CLOUDFLARE_ENV_FILE:-}"
if [[ -z "$ENV_FILE" ]]; then
  for candidate in /run/secrets/cloudflare.env "${HOME:-}/.config/weiqi-dev/.env"; do
    if [[ -f "$candidate" ]]; then ENV_FILE="$candidate"; break; fi
  done
fi

if [[ -n "$ENV_FILE" && -f "$ENV_FILE" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "$ENV_FILE"
  set +a
fi

# R2 S3 credentials are not needed by Wrangler and must not be inherited.
unset R2_ACCESS_KEY_ID R2_SECRET_ACCESS_KEY R2_ACCOUNT_ID

: "${CLOUDFLARE_API_TOKEN:?Set CLOUDFLARE_API_TOKEN in the shared Cloudflare env file}"
exec "$@"
