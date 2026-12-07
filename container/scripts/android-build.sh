#!/usr/bin/env bash
set -euo pipefail

WORKSPACE="${WEIQI_WORKSPACE:-/workspace}"
APP_DIR="$WORKSPACE/weiqi-bot/clients/app/android"
variant="debug"

case "${1:-}" in
  "") ;;
  --release) variant="release" ;;
  *) echo "Usage: weiqi build app [--release]" >&2; exit 2 ;;
esac

[[ -x "$APP_DIR/gradlew" ]] || { echo "Android project not found: $APP_DIR" >&2; exit 1; }

if [[ "$variant" == "release" ]]; then
  properties="${WEIQI_RELEASE_SIGNING_PROPERTIES:-/run/secrets/android-release/keystore.properties}"
  keystore="${WEIQI_RELEASE_KEYSTORE:-/run/secrets/android-release/release.keystore}"
  if [[ ! -r "$properties" || ! -r "$keystore" ]]; then
    echo "Release signing files are missing." >&2
    echo "Place the original release.keystore and keystore.properties in the host signing directory." >&2
    exit 1
  fi
  export WEIQI_RELEASE_SIGNING_PROPERTIES="$properties"
  export WEIQI_RELEASE_KEYSTORE="$keystore"
  task="assembleRelease"
  echo "Building signed Android Release APK with the mounted original keystore"
else
  task="assembleDebug"
  echo "Building Android Debug APK"
fi

cd "$APP_DIR"
exec ./gradlew "$task" --no-daemon --max-workers=1 -Dorg.gradle.jvmargs="-Xmx1536m -Dfile.encoding=UTF-8"
