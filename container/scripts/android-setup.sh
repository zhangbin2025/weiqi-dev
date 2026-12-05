#!/usr/bin/env bash
set -euo pipefail

SDK_ROOT="${ANDROID_HOME:-/opt/android-sdk}"
if [[ "$(uname -m)" != "x86_64" ]]; then
  echo "The Android command-line tools currently require an x86_64 Linux container." >&2
  echo "Use an amd64 container platform for Android builds on ARM hosts." >&2
  exit 1
fi
CMDLINE_TOOLS_VERSION="13114758"
ARCHIVE="/tmp/android-commandlinetools.zip"

mkdir -p "$SDK_ROOT/cmdline-tools"
if [[ ! -x "$SDK_ROOT/cmdline-tools/latest/bin/sdkmanager" ]]; then
  curl -fsSL "https://dl.google.com/android/repository/commandlinetools-linux-${CMDLINE_TOOLS_VERSION}_latest.zip" -o "$ARCHIVE"
  mkdir -p /tmp/android-commandlinetools
  unzip -q "$ARCHIVE" -d /tmp/android-commandlinetools
  rm -rf "$SDK_ROOT/cmdline-tools/latest"
  mv /tmp/android-commandlinetools/cmdline-tools "$SDK_ROOT/cmdline-tools/latest"
  rm -rf /tmp/android-commandlinetools "$ARCHIVE"
fi

SDKMANAGER="$SDK_ROOT/cmdline-tools/latest/bin/sdkmanager"
set +o pipefail
yes | "$SDKMANAGER" --licenses >/dev/null
set -o pipefail
"$SDKMANAGER" --install \
  'platform-tools' \
  'platforms;android-36' \
  'build-tools;36.0.0' \
  'ndk;27.1.12297006' \
  'cmake;3.22.1'
