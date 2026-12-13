#!/usr/bin/env bash
set -euo pipefail

# Compose represents an unset WEIQI_PROXY as empty environment values.
# Java sdkmanager treats an empty HTTP(S)_PROXY as a malformed URL, so
# remove empty proxy variables while preserving configured proxy values.
for name in HTTP_PROXY HTTPS_PROXY ALL_PROXY http_proxy https_proxy all_proxy NO_PROXY no_proxy JAVA_TOOL_OPTIONS; do
  if [[ -z "${!name:-}" ]]; then
    unset "$name"
  fi
done

SDK_ROOT="${ANDROID_HOME:-/opt/android-sdk}"
CMDLINE_TOOLS_REVISION="15859902"
CMDLINE_TOOLS_SHA256="4e4c464f145a7512b57d088ac6c278c03c9eea610886b35a5e0804e74eedf583"
NDK_VERSION="${ANDROID_NDK_VERSION:-27.1.12297006}"
SDKMANAGER="$SDK_ROOT/cmdline-tools/latest/bin/sdkmanager"

export ANDROID_HOME="$SDK_ROOT"
export ANDROID_SDK_ROOT="$SDK_ROOT"
mkdir -p "$SDK_ROOT/cmdline-tools"

if [[ ! -x "$SDKMANAGER" ]]; then
  echo "[android-sdk] Installing Android command-line tools..."
  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' EXIT
  archive="$tmp/commandlinetools.zip"
  curl -fL --retry 3 --retry-delay 2 "https://dl.google.com/android/repository/commandlinetools-linux-${CMDLINE_TOOLS_REVISION}_latest.zip" -o "$archive"
  echo "$CMDLINE_TOOLS_SHA256  $archive" | sha256sum --check --status || { echo "[android-sdk] Command-line tools checksum verification failed." >&2; exit 1; }
  mkdir -p "$tmp/unpacked"
  unzip -q "$archive" -d "$tmp/unpacked"
  [[ -x "$tmp/unpacked/cmdline-tools/bin/sdkmanager" ]] || { echo "[android-sdk] Downloaded archive has an unexpected layout." >&2; exit 1; }
  staged="$SDK_ROOT/cmdline-tools/.latest-new"
  rm -rf "$staged"
  mkdir -p "$staged"
  cp -a "$tmp/unpacked/cmdline-tools/." "$staged/"
  rm -rf "$SDK_ROOT/cmdline-tools/latest"
  mv "$staged" "$SDK_ROOT/cmdline-tools/latest"
  rm -rf "$tmp"
  trap - EXIT
fi

[[ -x "$SDKMANAGER" ]] || { echo "[android-sdk] sdkmanager installation failed: $SDKMANAGER" >&2; exit 1; }

echo "[android-sdk] Accepting Android SDK licenses..."
set +e
yes | "$SDKMANAGER" --sdk_root="$SDK_ROOT" --licenses
license_status=${PIPESTATUS[1]}
set -e
if [[ "$license_status" -ne 0 ]]; then echo "[android-sdk] Failed to accept SDK licenses." >&2; exit "$license_status"; fi

echo "[android-sdk] Installing required Android SDK packages..."
"$SDKMANAGER" --sdk_root="$SDK_ROOT" --install "platform-tools" "platforms;android-36" "build-tools;35.0.0" "ndk;$NDK_VERSION"

for required in "$SDK_ROOT/platform-tools/adb" "$SDK_ROOT/platforms/android-36/android.jar" "$SDK_ROOT/build-tools/35.0.0/aapt" "$SDK_ROOT/ndk/$NDK_VERSION/toolchains/llvm/prebuilt/linux-x86_64/bin/clang"; do
  if [[ ! -x "$required" && ! -f "$required" ]]; then echo "[android-sdk] Required SDK component is missing after installation: $required" >&2; exit 1; fi
done

OPENCL_HEADERS_COMMIT="a98488062f50c77c3e2edaf9c4f8dca7c41781ec"
OPENCL_HEADERS_DIR="$SDK_ROOT/weiqi-deps/OpenCL-Headers-$OPENCL_HEADERS_COMMIT"
if [[ ! -s "$OPENCL_HEADERS_DIR/CL/cl.h" ]]; then
  echo "[android-sdk] Installing pinned Khronos OpenCL headers..."
  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' EXIT
  curl --fail --location --show-error --retry 3 --retry-all-errors --connect-timeout 15 "https://codeload.github.com/KhronosGroup/OpenCL-Headers/tar.gz/$OPENCL_HEADERS_COMMIT" -o "$tmp/opencl-headers.tar.gz"
  mkdir -p "$OPENCL_HEADERS_DIR"
  tar -xzf "$tmp/opencl-headers.tar.gz" --strip-components=1 -C "$OPENCL_HEADERS_DIR"
  rm -rf "$tmp"
  trap - EXIT
fi
[[ -s "$OPENCL_HEADERS_DIR/CL/cl.h" ]] || { echo "[android-sdk] OpenCL headers installation failed." >&2; exit 1; }
echo "[android-sdk] OpenCL headers ready: $OPENCL_HEADERS_DIR"
echo "[android-sdk] Android SDK is ready at $SDK_ROOT"
"$SDKMANAGER" --sdk_root="$SDK_ROOT" --list_installed | sed -n '1,100p'
