#!/usr/bin/env bash
set -euo pipefail

SDK_ROOT="${ANDROID_HOME:-/opt/android-sdk}"
NDK_VERSION="27.1.12297006"
OPENCL_HEADERS_COMMIT="a98488062f50c77c3e2edaf9c4f8dca7c41781ec"
DEPS_ROOT="$SDK_ROOT/weiqi-deps"
OPENCL_HEADERS="$DEPS_ROOT/OpenCL-Headers-$OPENCL_HEADERS_COMMIT"
OPENCL_STUB_DIR="$DEPS_ROOT/opencl-stub"
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
CONTAINER_DIR="$(cd -- "$SCRIPT_DIR/.." && pwd)"
STUB_SOURCE="$CONTAINER_DIR/android/opencl_stub.c"
TEMP_ROOT="$(mktemp -d /tmp/weiqi-android-setup.XXXXXX)"
STAGING_DIR=""

cleanup() {
  rm -rf "$TEMP_ROOT"
  if [[ -n "$STAGING_DIR" && -d "$STAGING_DIR" ]]; then
    rm -rf "$STAGING_DIR"
  fi
}
trap cleanup EXIT

if [[ "$(uname -m)" != "x86_64" ]]; then
  echo "The Android command-line tools currently require an x86_64 Linux container." >&2
  echo "Use an amd64 container platform for Android builds on ARM hosts." >&2
  exit 1
fi

CMDLINE_TOOLS_VERSION="13114758"
mkdir -p "$SDK_ROOT/cmdline-tools"
SDKMANAGER="$SDK_ROOT/cmdline-tools/latest/bin/sdkmanager"
if [[ ! -x "$SDKMANAGER" ]]; then
  if [[ -e "$SDK_ROOT/cmdline-tools/latest" || -L "$SDK_ROOT/cmdline-tools/latest" ]]; then
    echo "Android command-line tools path already exists but sdkmanager is missing: $SDK_ROOT/cmdline-tools/latest" >&2
    echo "Refusing to replace existing files; inspect this directory before retrying." >&2
    exit 1
  fi
  ARCHIVE="$TEMP_ROOT/android-commandlinetools.zip"
  EXTRACT_DIR="$TEMP_ROOT/android-commandlinetools"
  curl -fsSL "https://dl.google.com/android/repository/commandlinetools-linux-${CMDLINE_TOOLS_VERSION}_latest.zip" -o "$ARCHIVE"
  mkdir -p "$EXTRACT_DIR"
  unzip -q "$ARCHIVE" -d "$EXTRACT_DIR"
  [[ -x "$EXTRACT_DIR/cmdline-tools/bin/sdkmanager" ]] || { echo 'Downloaded Android command-line tools are incomplete' >&2; exit 1; }
  mv "$EXTRACT_DIR/cmdline-tools" "$SDK_ROOT/cmdline-tools/latest"
fi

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
if [[ -e "$OPENCL_HEADERS" || -L "$OPENCL_HEADERS" ]]; then
  if [[ -f "$OPENCL_HEADERS/.weiqi-revision" ]] && \
     [[ "$(cat "$OPENCL_HEADERS/.weiqi-revision")" == "$OPENCL_HEADERS_COMMIT" ]] && \
     [[ -f "$OPENCL_HEADERS/CL/cl.h" ]]; then
    echo "OpenCL-Headers already ready: $OPENCL_HEADERS"
  else
    echo "OpenCL-Headers destination exists but does not match the pinned revision: $OPENCL_HEADERS" >&2
    echo "Existing files were preserved; inspect the directory before retrying." >&2
    exit 1
  fi
else
  STAGING_PATH="$DEPS_ROOT/.OpenCL-Headers-${OPENCL_HEADERS_COMMIT}.staging"
  if [[ -e "$STAGING_PATH" || -L "$STAGING_PATH" ]]; then
    echo "OpenCL-Headers staging path already exists: $STAGING_PATH" >&2
    echo "Existing files were preserved; inspect the directory before retrying." >&2
    exit 1
  fi
  mkdir "$STAGING_PATH"
  STAGING_DIR="$STAGING_PATH"
  ARCHIVE="$TEMP_ROOT/opencl-headers-${OPENCL_HEADERS_COMMIT}.tar.gz"
  curl -fsSL "https://codeload.github.com/KhronosGroup/OpenCL-Headers/tar.gz/${OPENCL_HEADERS_COMMIT}" -o "$ARCHIVE"
  tar -xzf "$ARCHIVE" --strip-components=1 -C "$STAGING_DIR"
  [[ -f "$STAGING_DIR/CL/cl.h" ]] || { echo 'Downloaded OpenCL-Headers archive is incomplete' >&2; exit 1; }
  printf '%s\n' "$OPENCL_HEADERS_COMMIT" > "$STAGING_DIR/.weiqi-revision"
  mv "$STAGING_DIR" "$OPENCL_HEADERS"
  STAGING_DIR=""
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
