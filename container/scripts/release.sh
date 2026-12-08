#!/usr/bin/env bash
set -euo pipefail

WORKSPACE="${WEIQI_WORKSPACE:-/workspace}"
BOT_DIR="$WORKSPACE/weiqi-bot"
DEV_DIR="$WORKSPACE/weiqi-dev"
WORKER_DIR="$DEV_DIR/container/bot"
DESKTOP_DIR="$BOT_DIR/clients/desktop"
ANDROID_DIR="$BOT_DIR/clients/app/android"
APK_FILE="$ANDROID_DIR/app/build/outputs/apk/release/app-release.apk"
WIN_DIR="$DESKTOP_DIR/dist-builder"
RELEASE_ENV="${WEIQI_RELEASE_ENV:-/run/secrets/release.env}"
ANDROID_HOME_IN_CONTAINER="${ANDROID_HOME:-/opt/android-sdk}"

fail() { echo "[release] ERROR: $*" >&2; exit 1; }
step() { printf '\n\n========== %s ==========\n' "$*"; }

[[ -f "$RELEASE_ENV" ]] || fail "发布配置不存在：$RELEASE_ENV"
set -a
# shellcheck disable=SC1090
source "$RELEASE_ENV"
set +a

# The legacy host .env also contains host-side paths. Keep container paths authoritative.
export ANDROID_HOME="$ANDROID_HOME_IN_CONTAINER"
export ANDROID_SDK_ROOT="$ANDROID_HOME_IN_CONTAINER"
export WEIQI_RELEASE_SIGNING_PROPERTIES="${WEIQI_RELEASE_SIGNING_PROPERTIES:-/run/secrets/android-release/keystore.properties}"
export WEIQI_RELEASE_KEYSTORE="${WEIQI_RELEASE_KEYSTORE:-/run/secrets/android-release/release.keystore}"
export ELECTRON_MIRROR="${ELECTRON_MIRROR:-https://npmmirror.com/mirrors/electron/}"
export ELECTRON_BUILDER_BINARIES_MIRROR="${ELECTRON_BUILDER_BINARIES_MIRROR:-https://npmmirror.com/mirrors/electron-builder-binaries/}"
export WINEARCH=win64
export WINEPREFIX="${WINEPREFIX:-$HOME/.wine-weiqi}"
export WINEDEBUG=-all
export CSC_IDENTITY_AUTO_DISCOVERY=false
unset WIN_CSC_LINK || true

: "${CLOUDFLARE_API_TOKEN:?发布配置缺少 CLOUDFLARE_API_TOKEN}"
: "${R2_ACCESS_KEY_ID:?发布配置缺少 R2_ACCESS_KEY_ID}"
: "${R2_SECRET_ACCESS_KEY:?发布配置缺少 R2_SECRET_ACCESS_KEY}"
[[ -d "$BOT_DIR/.git" ]] || fail "weiqi-bot 仓库不存在"
[[ -d "$WORKSPACE/weiqi-worker/.git" ]] || fail "weiqi-worker 仓库不存在"
[[ -f "$WORKER_DIR/src/index.js" && -f "$WORKER_DIR/wrangler.toml" ]] || fail "weiqi-dev/container/bot 部署源码或 wrangler.toml 不存在：$WORKER_DIR"
[[ -x "$ANDROID_HOME/build-tools/36.0.0/apksigner" ]] || find "$ANDROID_HOME/build-tools" -type f -name apksigner -perm -u+x -print -quit | grep -q . || fail "Android SDK build-tools/apksigner 未安装"
command -v wine >/dev/null 2>&1 || fail "Wine 未安装在统一开发容器中"
command -v xvfb-run >/dev/null 2>&1 || fail "xvfb-run 未安装"
command -v rclone >/dev/null 2>&1 || fail "rclone 未安装"

step "1/8 更新项目代码（开发环境定义由宿主机 setup 处理）"
if [[ "${WEIQI_SKIP_UPDATE:-0}" == "1" ]]; then
  echo "[skip] WEIQI_SKIP_UPDATE=1; using the checked-out local revisions"
else
  weiqi update --exclude weiqi-dev
fi

step "2/8 按各项目自己的锁文件安装依赖"
(cd "$DEV_DIR" && npm ci)
(cd "$WORKSPACE/weiqi-worker" && npm ci)
(cd "$BOT_DIR" && npm ci)
(cd "$DESKTOP_DIR" && npm ci)

step "3/8 运行测试并编译 TypeScript"
(cd "$BOT_DIR" && npm test)
(cd "$WORKSPACE/weiqi-worker" && npm run test:run)
(cd "$BOT_DIR" && npm run typecheck && npm run build)
(cd "$WORKSPACE/weiqi-worker" && npm run typecheck && npm run build)

step "4/8 构建 Web"
(cd "$BOT_DIR" && npm run build:web)
[[ -s "$BOT_DIR/dist-web/index.html" ]] || fail "Web 构建未生成 dist-web/index.html"
[[ -s "$BOT_DIR/dist-web/version.json" ]] || fail "Web 构建未生成 dist-web/version.json"
WEB_VERSION="$(node -p "require('$BOT_DIR/dist-web/version.json').version")"
[[ -n "$WEB_VERSION" && "$WEB_VERSION" != "undefined" ]] || fail "dist-web/version.json 缺少版本号"
echo "Web version: $WEB_VERSION"

step "5/8 构建 Windows 桌面包"
(cd "$DESKTOP_DIR" && npm run download-katago && npm run build)
mkdir -p "$WIN_DIR"
WIN_BUILD_STARTED="$(date +%s)"
(cd "$DESKTOP_DIR" && xvfb-run -a npx electron-builder --win zip --x64)
WIN_FILE="$(find "$WIN_DIR" -maxdepth 1 -type f -name 'WeiqiBot*.zip' -newermt "@$((WIN_BUILD_STARTED - 2))" -printf '%T@ %p\n' | sort -nr | head -1 | cut -d' ' -f2-)"
[[ -n "$WIN_FILE" && -s "$WIN_FILE" ]] || fail "本次 Windows 构建没有生成新的 WeiqiBot*.zip"
unzip -tq "$WIN_FILE" || fail "Windows ZIP 完整性检查失败"

step "6/8 构建并验证 Android Release APK"
[[ -f "${WEIQI_RELEASE_SIGNING_PROPERTIES:-/run/secrets/android-release/keystore.properties}" ]] || fail "缺少外置 Android Release 签名配置"
[[ -f "${WEIQI_RELEASE_KEYSTORE:-/run/secrets/android-release/release.keystore}" ]] || fail "缺少外置 Android Release keystore"
(cd "$ANDROID_DIR" && ./gradlew assembleRelease --no-daemon --max-workers=1 -Dorg.gradle.jvmargs='-Xmx1536m -Dfile.encoding=UTF-8')
[[ -s "$APK_FILE" ]] || fail "Android Release APK 未生成"
APKSIGNER="$(find "$ANDROID_HOME/build-tools" -type f -name apksigner -perm -u+x -print | sort -V | tail -1)"
[[ -n "$APKSIGNER" ]] || fail "找不到 apksigner"
"$APKSIGNER" verify --verbose "$APK_FILE" || fail "APK 签名验证失败"

step "7/8 检查全部产物并上传客户端包"
for artifact in "$BOT_DIR/dist-web/index.html" "$BOT_DIR/dist-web/version.json" "$WIN_FILE" "$APK_FILE"; do
  [[ -s "$artifact" ]] || fail "发布产物缺失或为空：$artifact"
done
sha256sum "$WIN_FILE" "$APK_FILE"
du -h "$WIN_FILE" "$APK_FILE"

R2_ACCOUNT_ID="${R2_ACCOUNT_ID:-726a32bfa4c2427b140839fb481875d3}"
RCLONE_CONFIG="$(mktemp /tmp/weiqi-r2-release.XXXXXX.conf)"
STAGING_DIR="$(mktemp -d /tmp/weiqi-bot-release.XXXXXX)"
cleanup() { rm -rf "$STAGING_DIR"; rm -f "$RCLONE_CONFIG"; }
trap cleanup EXIT
cat > "$RCLONE_CONFIG" <<EOF
[r2]
type = s3
provider = Other
access_key_id = $R2_ACCESS_KEY_ID
secret_access_key = $R2_SECRET_ACCESS_KEY
endpoint = https://$R2_ACCOUNT_ID.r2.cloudflarestorage.com
force_path_style = false
EOF
chmod 0600 "$RCLONE_CONFIG"
rclone copyto "$APK_FILE" r2:weiqi-app/weiqi-app.apk --config "$RCLONE_CONFIG" --s3-no-check-bucket --progress
rclone copyto "$WIN_FILE" r2:weiqi-app/WeiqiBot-win.zip --config "$RCLONE_CONFIG" --s3-no-check-bucket --progress

APK_SIZE="$(stat -c %s "$APK_FILE")"
WIN_SIZE="$(stat -c %s "$WIN_FILE")"
APK_REMOTE_SIZE="$(curl -fsS "https://bot.weiqi.lol/api/apk/info?verify=$(date +%s)" | jq -r '.size')"
WIN_REMOTE_SIZE="$(curl -fsS "https://bot.weiqi.lol/api/win/info?verify=$(date +%s)" | jq -r '.size')"
[[ "$APK_REMOTE_SIZE" == "$APK_SIZE" ]] || fail "R2 APK 上传校验失败：本地 $APK_SIZE，服务端 $APK_REMOTE_SIZE"
[[ "$WIN_REMOTE_SIZE" == "$WIN_SIZE" ]] || fail "R2 Windows 上传校验失败：本地 $WIN_SIZE，服务端 $WIN_REMOTE_SIZE"

step "8/8 部署 Web 并验证线上版本"
WRANGLER="$DEV_DIR/node_modules/.bin/wrangler"
[[ -x "$WRANGLER" ]] || fail "weiqi-dev 的 Wrangler 未安装，请按 weiqi-dev 项目依赖说明安装"
cp -a "$WORKER_DIR/src" "$STAGING_DIR/src"
cp "$WORKER_DIR/wrangler.toml" "$STAGING_DIR/wrangler.toml"
if [[ -f "$WORKER_DIR/package.json" ]]; then cp "$WORKER_DIR/package.json" "$STAGING_DIR/package.json"; fi
mkdir -p "$STAGING_DIR/public"
cp -a "$BOT_DIR/dist-web/." "$STAGING_DIR/public/"
(
  cd "$STAGING_DIR"
  "$WRANGLER" deploy --config wrangler.toml
)

PUBLISHED_VERSION="$(curl -fsS "https://bot.weiqi.lol/version.json?verify=$(date +%s)" | jq -r '.version')"
[[ "$PUBLISHED_VERSION" == "$WEB_VERSION" ]] || fail "Web 版本校验失败：期望 $WEB_VERSION，线上 $PUBLISHED_VERSION"
curl -fsS "https://bot.weiqi.lol/api/apk/info?verify=$(date +%s)" | jq -e --argjson size "$APK_SIZE" '.size == $size' >/dev/null
curl -fsS "https://bot.weiqi.lol/api/win/info?verify=$(date +%s)" | jq -e --argjson size "$WIN_SIZE" '.size == $size' >/dev/null

echo
echo "发布完成：Web version $WEB_VERSION"
echo "Web:     https://bot.weiqi.lol/"
echo "Android: https://bot.weiqi.lol/apk"
echo "Windows: https://bot.weiqi.lol/win"
