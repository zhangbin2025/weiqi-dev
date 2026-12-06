#!/usr/bin/env bash
set -euo pipefail

SDK_ROOT="${ANDROID_HOME:-/opt/android-sdk}"
NDK_VERSION="27.1.12297006"
OPENCL_HEADERS_COMMIT="a98488062f50c77c3e2edaf9c4f8dca7c41781ec"
DEPS_ROOT="$SDK_ROOT/weiqi-deps"
OPENCL_HEADERS="$DEPS_ROOT/OpenCL-Headers"
OPENCL_STUB_DIR="$DEPS_ROOT/opencl-stub"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
STUB_SOURCE="${WEIQI_CONTAINER_DIR:-/opt/weiqi-container}/android/opencl_stub.c"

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
  "ndk;$NDK_VERSION" \
  'cmake;3.22.1'

NDK_PATH="$SDK_ROOT/ndk/$NDK_VERSION"
CLANG="$NDK_PATH/toolchains/llvm/prebuilt/linux-x86_64/bin/aarch64-linux-android24-clang"
[[ -x "$CLANG" ]] || { echo "Android NDK compiler not found: $CLANG" >&2; exit 1; }
[[ -f "$STUB_SOURCE" ]] || { echo "OpenCL stub source not found: $STUB_SOURCE" >&2; exit 1; }

mkdir -p "$DEPS_ROOT"
if [[ ! -f "$OPENCL_HEADERS/.weiqi-revision" ]] ||    [[ "$(cat "$OPENCL_HEADERS/.weiqi-revision" 2>/dev/null || true)" != "$OPENCL_HEADERS_COMMIT" ]] ||    [[ ! -f "$OPENCL_HEADERS/CL/cl.h" ]]; then
  ARCHIVE="/tmp/opencl-headers-${OPENCL_HEADERS_COMMIT}.tar.gz"
  EXTRACT_DIR="$(mktemp -d)"
  curl -fsSL "https://codeload.github.com/KhronosGroup/OpenCL-Headers/tar.gz/${OPENCL_HEADERS_COMMIT}" -o "$ARCHIVE"
  tar -xzf "$ARCHIVE" -C "$EXTRACT_DIR"
  SOURCE_DIR="$(find "$EXTRACT_DIR" -mindepth 1 -maxdepth 1 -type d -print -quit)"
  rm -rf "$OPENCL_HEADERS"
  mv "$SOURCE_DIR" "$OPENCL_HEADERS"
  printf '%s\n' "$OPENCL_HEADERS_COMMIT" > "$OPENCL_HEADERS/.weiqi-revision"
  rm -rf "$EXTRACT_DIR" "$ARCHIVE"
fi

mkdir -p "$OPENCL_STUB_DIR"
"$CLANG" -fPIC -shared -O2 -Wl,-soname,libOpenCL.so \
  "$STUB_SOURCE" -o "$OPENCL_STUB_DIR/libOpenCL.so"

file "$OPENCL_STUB_DIR/libOpenCL.so"
readelf -h "$OPENCL_STUB_DIR/libOpenCL.so" | grep -E 'Class:|Machine:'
readelf -d "$OPENCL_STUB_DIR/libOpenCL.so" | grep SONAME
printf '\nAndroid build dependencies ready:\n'
printf '  NDK: %s\n' "$NDK_PATH"
printf '  OpenCL-Headers: %s (%s)\n' "$OPENCL_HEADERS" "$OPENCL_HEADERS_COMMIT"
printf '  OpenCL stub: %s\n' "$OPENCL_STUB_DIR/libOpenCL.so"
