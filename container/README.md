# WeiQi Container

统一的 WeiQi 开发环境。项目源码放在宿主机工作区并挂载进容器；工具链和缓存由 Docker 镜像/命名卷管理。容器重建不会删除源码。

## 首次部署

宿主机需要预先安装并启动 Docker Engine 和 Docker Compose plugin。Linux/macOS 可在终端执行；Windows 建议通过启用 Docker Desktop 集成的 WSL2 发行版执行。公开仓库无需 GitHub 授权；私有仓库按下文显式提供凭据。新机器可执行：

```bash
curl -fsSL https://raw.githubusercontent.com/zhangbin2025/weiqi-dev/main/container/bootstrap.sh | bash
```

默认工作区为 `~/weiqi-build`，也可通过 `WEIQI_WORKSPACE=/path/to/weiqi-build` 指定。后续更新环境并启动：

```bash
~/weiqi-build/weiqi-dev/container/setup.sh
```

## 容器内命令

```bash
weiqi doctor
weiqi status
weiqi update
weiqi test weiqi-dev
weiqi test weiqi-bot
weiqi build weiqi-bot
weiqi wrangler proxy dev
weiqi wrangler llm dev
weiqi android-setup
weiqi photo-training-setup
```

`weiqi update` 只更新工作区干净的 Git 仓库，使用 fast-forward；遇到未提交修改、分叉或 detached HEAD 会停止该仓库更新，不会 reset、stash 或覆盖本地工作。

## 当前项目清单

- `weiqi-dev`
- `weiqi-worker`
- `weiqi-bot`（依赖同级 `weiqi-worker`）
- `weiqi-proxy`
- `weiqi-assets`
- `weiqi-photo`
- `weiqi-llm`（Private GitHub 仓库；需要宿主机提供 GitHub 读取凭据）

## 环境边界

- 基础镜像固定 Ubuntu 24.04、Node.js 22.22.2、Python 3.12、OpenJDK 17；包含 Git、SSH client、jq、编译工具链、CMake 等。
- Android SDK/NDK 和 `weiqi-photo` 的训练依赖体积较大，按需安装到持久化卷，不塞进基础镜像。Android 官方命令行工具当前按 x86_64 Linux 容器安装；ARM 主机需使用 amd64 容器平台构建 Android。
- 公开仓库可直接通过 HTTPS 克隆/拉取。`weiqi-llm` 是私有仓库：宿主机需先配置 GitHub HTTPS 凭据，推荐使用权限为 600 的 `~/.git-credentials`。setup 会自动只读挂载该文件（也可通过 `WEIQI_GIT_CREDENTIALS=/path/to/file` 指定其他文件）；凭据不会进入镜像，也不会由容器写回。新机器只需配置一次凭据即可。
- Git 用户配置从宿主机只读挂载；请在宿主机配置 `user.name` / `user.email`，容器提交时沿用该身份。项目源码直接挂载自宿主机工作区。
- npm、pip、Android SDK 缓存及容器 HOME 使用命名卷。
- 不把项目 `.env`、Cloudflare 凭据、Agent 配置或其他部署密钥复制进镜像。

## 安全说明

不要将 Token 写入 Git remote URL、Dockerfile、镜像构建参数或仓库文件。部署凭据继续放在各项目仓库外的本地配置中。

## Android KataGo 编译

```bash
weiqi android-setup
weiqi katago-android-build          # 默认 KataGo v1.18.0
weiqi katago-android-build 1.18.0
```

Android 交叉编译固定使用 NDK `27.1.12297006`、Android API 24、`arm64-v8a` 和 OpenCL 后端。`android-setup` 会把 NDK、固定提交的 Khronos OpenCL-Headers，以及由 NDK 编译的 ARM64 OpenCL 链接 stub 放在 Android SDK 持久化卷中。stub 只用于链接，不提供运行时 OpenCL 实现；运行时仍使用设备系统驱动或应用已有的 clvk。

KataGo 源码版本标签会先解析为固定 commit，再下载对应源码归档；编译不依赖 Git clone，也不把构建机的 Git 状态写入二进制。编译默认最多并行 2 个任务，产物写入 Android SDK 持久化卷下独立生成的目录（`/opt/android-sdk/weiqi-build-output/katago-android/`），不会覆盖项目 `jniLibs` 中的文件；只生成 `libkatago.so` 和 NDK 的 `libc++_shared.so`，不会下载、编译或替换 `libOpenCL.so`。当前不启用 `BUILD_DISTRIBUTED`，不安装 libzip，因此 GTP、分析和对局引擎可用，但不包含分布式训练数据写入功能。需要在 Android 设备上验证实际 OpenCL 运行效果；容器内只能验证交叉编译产物的 ELF 架构和动态依赖。
