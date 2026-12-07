FROM ubuntu:24.04

ARG TARGETARCH
ARG DEV_UID=1000
ARG DEV_GID=1000
ARG NODE_VERSION=22.22.2

ENV DEBIAN_FRONTEND=noninteractive \
    LANG=C.UTF-8 \
    LC_ALL=C.UTF-8 \
    TZ=Asia/Shanghai \
    NODE_ENV=development \
    ANDROID_HOME=/opt/android-sdk \
    ANDROID_SDK_ROOT=/opt/android-sdk \
    ANDROID_NDK_VERSION=27.1.12297006 \
    OPENCL_HEADERS=/opt/android-sdk/weiqi-deps/OpenCL-Headers-a98488062f50c77c3e2edaf9c4f8dca7c41781ec \
    OPENCL_STUB=/opt/android-sdk/weiqi-deps/opencl-stub/libOpenCL.so \
    JAVA_HOME=/usr/lib/jvm/java-17-openjdk-amd64 \
    PLAYWRIGHT_BROWSERS_PATH=/opt/weiqi-home/.cache/ms-playwright \
    PATH=/opt/android-sdk/cmdline-tools/latest/bin:/opt/android-sdk/platform-tools:/usr/local/bin:$PATH

# Bootstrap the CA trust store from the host. The minimal Ubuntu base image
# has no CA bundle yet, so APT cannot validate HTTPS until ca-certificates is
# installed. setup.sh stages the host's public CA bundle in the build context
# and removes it after the build.
COPY weiqi-dev/container/.build-bootstrap/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt

# Use the official Ubuntu archive over HTTPS. The configured network proxy
# rejects HTTP requests and cannot reach security.ubuntu.com, while the main
# archive serves all Noble pockets including noble-security.
RUN sed -i \
      -e 's|http://archive.ubuntu.com/ubuntu|https://archive.ubuntu.com/ubuntu|g' \
      -e 's|http://security.ubuntu.com/ubuntu|https://archive.ubuntu.com/ubuntu|g' \
      /etc/apt/sources.list.d/ubuntu.sources \
    && dpkg --add-architecture i386 \
    && apt-get update \
    && apt-get install -y --no-install-recommends \
      bash ca-certificates curl git openssh-client jq \
      python3 python3-dev python3-venv python3-pip \
      build-essential cmake pkg-config \
      unzip zip xz-utils file procps lsof iproute2 \
      openjdk-17-jdk-headless wine wine64 wine32:i386 xvfb rclone tini \
    && rm -rf /var/lib/apt/lists/*

RUN set -eux; \
    case "${TARGETARCH:-amd64}" in \
      amd64) NODE_ARCH=x64 ;; \
      arm64) NODE_ARCH=arm64 ;; \
      *) echo "Unsupported architecture: ${TARGETARCH}" >&2; exit 1 ;; \
    esac; \
    NODE_FILE="node-v${NODE_VERSION}-linux-${NODE_ARCH}.tar.xz"; \
    curl -fsSLO "https://nodejs.org/dist/v${NODE_VERSION}/${NODE_FILE}"; \
    curl -fsS "https://nodejs.org/dist/v${NODE_VERSION}/SHASUMS256.txt" -o SHASUMS256.txt; \
    grep " ${NODE_FILE}$" SHASUMS256.txt | sha256sum -c -; \
    tar -xJf "${NODE_FILE}" -C /usr/local --strip-components=1 --no-same-owner; \
    rm -f "${NODE_FILE}" SHASUMS256.txt; \
    node --version; npm --version

RUN set -eux; \
    if ! getent group "${DEV_GID}" >/dev/null; then groupadd --gid "${DEV_GID}" weiqi-dev; fi; \
    useradd --non-unique --uid "${DEV_UID}" --gid "${DEV_GID}" --home-dir /opt/weiqi-home --create-home --shell /bin/bash dev; \
    mkdir -p /workspace /opt/android-sdk /opt/venvs /run/secrets \
      /opt/weiqi-home/.npm /opt/weiqi-home/.cache/pip /opt/weiqi-home/.cache/ms-playwright; \
    chown -R "${DEV_UID}:${DEV_GID}" /workspace /opt/weiqi-home /opt/android-sdk /opt/venvs

# Keep only a stable command shim in the image. The actual command and
# project scripts are loaded from the mounted GitHub workspace at runtime.
RUN set -eux; \
    printf '%s\n' \
      '#!/usr/bin/env bash' \
      'set -euo pipefail' \
      'exec /workspace/weiqi-dev/container/bin/weiqi "$@"' \
      > /usr/local/bin/weiqi; \
    chmod 0755 /usr/local/bin/weiqi

WORKDIR /workspace
USER dev
ENV HOME=/opt/weiqi-home GRADLE_USER_HOME=/opt/weiqi-home/.gradle ANDROID_USER_HOME=/opt/weiqi-home/.android
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["sleep", "infinity"]
