# 新机器安装（统一代理入口）

目标环境：Ubuntu 24.04 x86_64。项目源码默认放在宿主机 `~/weiqi-build`。

## 1. 设置唯一代理变量（按需）

需要代理时，在当前终端设置实际可用的 HTTP 代理入口（HTTPS 请求通过 CONNECT 隧道）：

```bash
export WEIQI_PROXY="http://代理地址:端口"
if [[ -n "$WEIQI_PROXY" ]]; then
  export HTTP_PROXY="$WEIQI_PROXY" HTTPS_PROXY="$WEIQI_PROXY" ALL_PROXY="$WEIQI_PROXY"
  export http_proxy="$WEIQI_PROXY" https_proxy="$WEIQI_PROXY" all_proxy="$WEIQI_PROXY"
fi
```

不需要代理则跳过。只支持无认证的 http:// 代理入口（HTTPS 目标通过 CONNECT 隧道访问），不要求固定地址或端口；不需要 Python 转发器。此设置在当前终端会话有效。

## 2. 安装宿主机工具

使用 Docker 官方 Ubuntu 软件源，确保 Docker Compose 与 Buildx 版本满足构建所需功能：

```bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl git python3
sudo install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /tmp/docker.asc
sudo install -m 0644 /tmp/docker.asc /etc/apt/keyrings/docker.asc
rm -f /tmp/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "${UBUNTU_CODENAME:-$VERSION_CODENAME}") stable" | sudo tee /etc/apt/sources.list.d/docker.list >/dev/null
sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo systemctl enable --now docker
sudo usermod -aG docker "$USER"
newgrp docker
docker compose version  # 需为 2.27.1 或更新版本
docker buildx version
```

如果设置了 `WEIQI_PROXY`，APT 子命令需要通过它访问软件源。请将上面两处 `apt-get` 命令替换为以下形式（其余步骤不变）：

```bash
sudo env http_proxy="$WEIQI_PROXY" https_proxy="$WEIQI_PROXY" HTTP_PROXY="$WEIQI_PROXY" HTTPS_PROXY="$WEIQI_PROXY" apt-get update
sudo env http_proxy="$WEIQI_PROXY" https_proxy="$WEIQI_PROXY" HTTP_PROXY="$WEIQI_PROXY" HTTPS_PROXY="$WEIQI_PROXY" apt-get install -y ca-certificates curl git python3
```

添加 Docker 软件源之后，再对其执行的两条 `apt-get update/install` 命令也使用相同的 `sudo env ...` 前缀。

配置 Git 身份和 GitHub 私有仓库读取凭据（`weiqi-llm` 是私有仓库）：

```bash
git config --global user.name "你的名字"
git config --global user.email "你的 GitHub 邮箱"
touch ~/.git-credentials
chmod 600 ~/.git-credentials
```

在 `~/.git-credentials` 中安全写入可读取私有仓库的 GitHub HTTPS 凭据；不要把 Token 写进命令历史或仓库。

准备 Android 发布签名文件：

```bash
mkdir -p ~/.config/weiqi-dev/release-signing
chmod 700 ~/.config/weiqi-dev/release-signing
# 放入 keystore.properties 和 release.keystore
chmod 600 ~/.config/weiqi-dev/release-signing/*
```

准备 Cloudflare/R2 凭据文件：

```bash
mkdir -p ~/.config/weiqi-dev
chmod 700 ~/.config/weiqi-dev
touch ~/.config/weiqi-dev/.env
chmod 600 ~/.config/weiqi-dev/.env
```

文件配置以下变量（两个 Account ID 可选；R2_ACCOUNT_ID 未配置时使用项目默认账号）：

```dotenv
CLOUDFLARE_API_TOKEN=...
CLOUDFLARE_ACCOUNT_ID=...
R2_ACCESS_KEY_ID=...
R2_SECRET_ACCESS_KEY=...
R2_ACCOUNT_ID=...
```

代理变量不写入该凭据文件。

## 3. 一条命令安装容器和项目

```bash
set -o pipefail
curl -fsSL https://raw.githubusercontent.com/zhangbin2025/weiqi-dev/main/container/bootstrap-clean.sh | bash
```

脚本会先配置 Docker daemon 代理并验证镜像拉取，再克隆仓库、构建启动容器、安装 Android SDK/NDK、初始化全部项目、安装项目依赖，并执行真实的构建与发布链路验收。默认工作区为 `~/weiqi-build`，可预先设置 `WEIQI_WORKSPACE` 自定义。

代理自动用于宿主机 Git/curl、Docker daemon 镜像拉取、Docker build 和容器运行时。容器采用 host 网络，直接复用宿主机网络与本机代理，不需要网关探测、转发脚本或额外后台服务。镜像构建也需要 BuildKit 的 host 网络授权，因此要求 Docker Compose 2.27.1 或更新版本；安装后由 setup 脚本检查版本。

**网络隔离说明：** host 网络意味着开发容器与宿主机共享网络命名空间，不再具有独立 bridge 网络隔离。仅建议在可信的个人开发机上使用。

项目只管理自己的 Docker systemd drop-in，不覆盖其他 Docker 配置。首次安装时，setup 会按 `WEIQI_PROXY` 配置 Docker daemon。日常容器代理切换请使用下文的轻量 `proxy-mode.sh`，无需再次运行安装脚本；切换不会触发镜像重建。

## 4. 运行时切换代理（无需重新安装）

容器安装完成后，代理开关使用宿主机脚本完成。它只重新创建 `dev` 容器以刷新环境变量，不构建镜像、不安装 SDK、不更新项目、不运行构建验收，也不会修改 Agent 配置、Token 或命名卷。

启用代理（每次在需要代理的终端中提供实际可用的代理地址）：

```bash
WEIQI_PROXY="http://127.0.0.1:1080" bash ~/weiqi-build/weiqi-dev/container/proxy-mode.sh on
```

关闭代理并清除容器内所有非空代理变量：

```bash
bash ~/weiqi-build/weiqi-dev/container/proxy-mode.sh off
```

脚本会复用安装时的工作区、签名文件、GitHub 凭据和 Cloudflare 环境文件路径，并使用 Compose 的 `--no-build --force-recreate` 更新容器。容器启动后 Agent supervisor 会自动重启并继承新的网络环境。

注意：`docker restart weiqi-dev` 只重启旧容器，不会刷新其创建时保存的环境变量；切换代理必须运行上述脚本。该脚本不修改 Docker daemon 的代理配置；Docker 镜像拉取/构建代理仍由首次安装时的 Docker daemon 配置管理。

## 5. 验证和启动 MCP Agent

```bash
docker exec -it weiqi-dev weiqi doctor
docker exec -it weiqi-dev weiqi status
docker exec -it weiqi-dev weiqi agent install
```

容器日常重启请使用 Docker 容器命令，不要直接运行 `docker compose restart`（Compose 会重新解析安装时的必填路径变量）：

```bash
docker restart weiqi-dev
```

Agent 安装会构建程序、同步 Cloudflare Worker 凭据并部署 Worker。当前 Agent 配置允许执行任意命令（`allowedCommands: ["*"]`），只应连接可信的私有环境。查看日志：

```bash
docker exec -it weiqi-dev tail -n 50 /opt/weiqi-home/.config/weiqi-dev/agent.log
```

进入容器：

```bash
docker exec -it weiqi-dev weiqi shell
```

安装完成前会自动执行：weiqi-dev Agent 编译、weiqi-worker 编译、weiqi-assets 清单校验、weiqi-photo 模型与训练源码检查、weiqi-bot TypeScript/Web/CLI 构建、Windows x64 ZIP 打包、Android Release APK 构建与签名证书校验、KataGo Android 升级依赖 dry-run、Cloudflare Token 身份验证、Agent/bot/proxy 三个 Worker dry-run，以及 R2 Bucket 实际临时写入与清理检查。安装过程不会部署 Worker 或上传正式 APK/Windows 包；生产部署仍使用各项目自己的 deploy 命令。

## 6. 后续更新

新终端会话需要代理时，只需重新设置 `WEIQI_PROXY`；setup 会自动更新环境仓库和所有项目，再执行：

```bash
cd ~/weiqi-build/weiqi-dev
bash container/setup.sh
```

源码和配置在宿主机工作区；容器实例因代理配置变化而重新创建，不会删除源码及命名卷缓存。代理开关不会重建镜像。只有修改 Dockerfile 或需要更新工具链镜像时，才显式运行 `WEIQI_REBUILD_IMAGE=1 bash container/setup.sh`。签名文件、GitHub 凭据和 Cloudflare/R2 凭据始终保留在宿主机，不进入镜像或 Git。
