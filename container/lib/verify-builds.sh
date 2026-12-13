#!/usr/bin/env bash
set -euo pipefail

WORKSPACE="${WEIQI_WORKSPACE:-/workspace}"
DEV_ROOT="$WORKSPACE/weiqi-dev"
BOT_ROOT="$WORKSPACE/weiqi-bot"
WORKER_ROOT="$WORKSPACE/weiqi-worker"
PROXY_ROOT="$WORKSPACE/weiqi-proxy"
ASSETS_ROOT="$WORKSPACE/weiqi-assets"
CLOUDFLARE_ENV="$DEV_ROOT/scripts/with-cloudflare-env.sh"

for dir in "$DEV_ROOT" "$BOT_ROOT" "$WORKER_ROOT" "$PROXY_ROOT" "$ASSETS_ROOT" "$WORKSPACE/weiqi-photo" "$WORKSPACE/weiqi-llm"; do
  [[ -d "$dir/.git" ]] || { echo "[verify] Required Git repository missing: $dir" >&2; exit 1; }
done

for key in CLOUDFLARE_API_TOKEN R2_ACCESS_KEY_ID R2_SECRET_ACCESS_KEY; do
  grep -Eq "^[[:space:]]*(export[[:space:]]+)?${key}=" /run/secrets/cloudflare.env || {
    echo "[verify] Missing $key in /run/secrets/cloudflare.env" >&2
    exit 1
  }
done

echo "[verify] Installing weiqi-dev workspace dependencies"
(cd "$DEV_ROOT" && npm ci --no-audit --no-fund)
echo "[verify] Building Agent and shared packages"
(cd "$DEV_ROOT" && npm run build)
echo "[verify] Validating weiqi-dev Agent Worker bundle without deploying"
(
  cd "$DEV_ROOT/apps/cloudflare"
  bash "$CLOUDFLARE_ENV" "$DEV_ROOT/node_modules/.bin/wrangler" deploy --dry-run
)

echo "[verify] Installing and building weiqi-worker"
(cd "$WORKER_ROOT" && npm ci --no-audit --no-fund && npm run build)

echo "[verify] Validating weiqi-photo model and Python training source syntax"
[[ -s "$WORKSPACE/weiqi-photo/training/out-cnn/cnn.onnx" ]] || { echo "[verify] Committed ONNX model is missing." >&2; exit 1; }
python3 -m compileall -q "$WORKSPACE/weiqi-photo/training"

echo "[verify] Validating static extension assets"
(cd "$ASSETS_ROOT" && node scripts/validate.mjs)

echo "[verify] Installing weiqi-bot dependencies"
(cd "$BOT_ROOT" && npm ci --no-audit --no-fund)
echo "[verify] TypeScript compiling weiqi-bot"
(cd "$BOT_ROOT" && npm run build)
echo "[verify] Building standalone CLI"
(cd "$BOT_ROOT" && npm run build:cli)

echo "[verify] Building Windows x64 package, Android Release APK, and checking R2 write access"
(cd "$BOT_ROOT" && npm run deploy:check)
echo "[verify] Checking KataGo Android source-upgrade prerequisites"
(cd "$BOT_ROOT" && npm run upgrade:katago -- 1.18.0 --dry-run)

echo "[verify] Validating Cloudflare authentication"
(
  cd "$BOT_ROOT/devtools/deployment/cloudflare"
  bash "$CLOUDFLARE_ENV" npx --yes wrangler@4.170.0 whoami
)
echo "[verify] Validating complete weiqi-bot web asset sync and Worker deployment path without publishing"
bash "$CLOUDFLARE_ENV" node "$BOT_ROOT/devtools/deployment/cloudflare/deploy.mjs" --check
echo "[verify] Validating weiqi-proxy Worker bundle without deploying"
(
  cd "$PROXY_ROOT"
  bash "$CLOUDFLARE_ENV" npx --yes wrangler@4.170.0 deploy --dry-run
)

echo "[verify] Confirming builds left every source checkout clean"
for dir in "$DEV_ROOT" "$BOT_ROOT" "$WORKER_ROOT" "$PROXY_ROOT" "$ASSETS_ROOT" "$WORKSPACE/weiqi-photo" "$WORKSPACE/weiqi-llm"; do
  if [[ -n "$(git -C "$dir" status --porcelain)" ]]; then
    echo "[verify] Build left source changes in $dir; refusing to report a clean environment." >&2
    git -C "$dir" status --short >&2
    exit 1
  fi
done

echo "[verify] All local build, signing, Cloudflare and R2 checks passed."
