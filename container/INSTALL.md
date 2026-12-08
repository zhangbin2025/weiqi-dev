# 新机器安装（极简步骤）

目标环境：Ubuntu 24.04 x86_64。所有项目源码放在宿主机 `~/weiqi-build`，由 Docker 容器统一提供开发工具链。

## 1. 宿主机准备

安装 Docker、Compose、Buildx：

```bash
sudo apt update
sudo apt install -y git curl ca-certificates docker.io docker-compose-v2 docker-buildx
sudo systemctl enable --now docker
sudo usermod -aG docker "$USER"
newgrp docker
docker compose version
docker buildx version
docker run --rm hello-world
```

配置 Git 身份和 GitHub 私有仓库读取凭据（`weiqi-llm` 是私有仓库）：

```bash
git config --global user.name "你的名字"
git config --global user.email "你的 GitHub 邮箱"
touch ~/.git-credentials
chmod 600 ~/.git-credentials
```

在 `~/.git-credentials` 中安全写入可读取私有仓库的 GitHub HTTPS 凭据；不要把 Token 写进命令历史或仓库。

准备 Android 发布签名文件（从可信来源安全复制，不要提交 Git）：

```bash
mkdir -p ~/.config/weiqi-dev/release-signing
chmod 700 ~/.config/weiqi-dev/release-signing
# 放入 keystore.properties 和 release.keystore
chmod 600 ~/.config/weiqi-dev/release-signing/*
```

准备 Cloudflare 凭据文件 `~/.config/weiqi-dev/.env`。Agent 部署至少需要 `CLOUDFLARE_API_TOKEN`；涉及 R2 发布时还需对应的 Account ID 和 R2 密钥：

```bash
mkdir -p ~/.config/weiqi-dev
chmod 700 ~/.config/weiqi-dev
touch ~/.config/weiqi-dev/.env
# 在 ~/.config/weiqi-dev/.env 中填写所需变量
chmod 600 ~/.config/weiqi-dev/.env
```

变量名：`CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID`、`R2_ACCESS_KEY_ID`、`R2_SECRET_ACCESS_KEY`、`R2_ACCOUNT_ID`。

网络要求：宿主机代理上游监听 `127.0.0.1:1080`，并启动宿主机 TCP 转发器，将 Docker bridge gateway 的 `:1081` 转发到 `127.0.0.1:1080`。先让宿主机命令使用本地代理：

```bash
export HTTP_PROXY=http://127.0.0.1:1080
export HTTPS_PROXY=http://127.0.0.1:1080
export http_proxy="$HTTP_PROXY"
export https_proxy="$HTTPS_PROXY"
```

转发器是宿主机网络组件，不由容器安装脚本生成；需先将脚本部署到新机器。当前机器使用 `~/.local/bin/weiqi-proxy-forward.py`，启动命令：

```bash
mkdir -p ~/.local/state
nohup python3 ~/.local/bin/weiqi-proxy-forward.py > ~/.local/state/weiqi-proxy-forward.log 2>&1 < /dev/null &
```

## 2. 一条命令安装容器和项目

```bash
curl -fsSL https://raw.githubusercontent.com/zhangbin2025/weiqi-dev/main/container/bootstrap.sh | bash
```

默认创建 `~/weiqi-build`，克隆项目仓库、构建并启动 `weiqi-dev` 容器，初始化项目并执行环境检查。需要自定义工作区时，先设置 `WEIQI_WORKSPACE`。

## 3. 验证和启动 MCP Agent

```bash
docker exec -it weiqi-dev weiqi doctor
docker exec -it weiqi-dev weiqi status
docker exec -it weiqi-dev weiqi agent install
```

Agent 安装会构建程序、同步 Cloudflare Worker 凭据并部署 Worker。当前安装命令生成的 Agent 配置允许执行任意命令（`allowedCommands: ["*"]`），只应连接可信的私有环境；查看连接日志：

```bash
docker exec -it weiqi-dev tail -n 50 /opt/weiqi-home/.config/weiqi-dev/agent.log
```

进入容器：

```bash
docker exec -it weiqi-dev weiqi shell
```

各项目的依赖安装、测试、构建和发布，进入对应目录后按该项目自己的 README 执行。

## 4. 后续更新

```bash
cd ~/weiqi-build/weiqi-dev
git pull --ff-only
bash container/setup.sh
```

源码和配置在宿主机工作区；容器重建不会删除源码及命名卷缓存。签名文件、GitHub 凭据和 Cloudflare 凭据始终保留在宿主机，不进入镜像或 Git。
