#!/usr/bin/env bash
set -euo pipefail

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
set +o pipefail
yes | "$SDKMANAGER" --sdk_root="$SDK_ROOT" --licenses
license_status=${PIPESTATUS[1]}
set -o pipefail
if [[ "$license_status" -ne 0 ]]; then echo "[android-sdk] Failed to accept SDK licenses." >&2; exit "$license_status"; fi

echo "[android-sdk] Installing required Android SDK packages..."
"$SDKMANAGER" --sdk_root="$SDK_ROOT" --install "platform-tools" "platforms;android-36" "build-tools;35.0.0" "ndk;$NDK_VERSION"

for required in "$SDK_ROOT/platform-tools/adb" "$SDK_ROOT/platforms/android-36/android.jar" "$SDK_ROOT/build-tools/35.0.0/aapt" "$SDK_ROOT/ndk/$NDK_VERSION/toolchains/llvm/prebuilt/linux-x86_64/bin/clang"; do
  if [[ ! -x "$required" && ! -f "$required" ]]; then echo "[android-sdk] Required SDK component is missing after installation: $required" >&2; exit 1; fi
done

echo "[android-sdk] Android SDK is ready at $SDK_ROOT"
"$SDKMANAGER" --sdk_root="$SDK_ROOT" --list_installed | sed -n '1,100p'
