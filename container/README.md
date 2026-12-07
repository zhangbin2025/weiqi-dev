# WeiQi Container

统一的 WeiQi 开发环境。项目源码放在宿主机工作区并挂载进容器；Docker 镜像只固化变化较少的操作系统、语言运行时、编译工具和系统依赖，项目命令、构建/发布脚本及项目清单始终从挂载的 GitHub 工作区读取。缓存由命名卷管理，容器重建不会删除源码或缓存。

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
weiqi build app                 # Android Debug APK
weiqi build app --release       # signed Android Release APK
weiqi wrangler proxy dev
weiqi wrangler llm dev
weiqi android-setup
weiqi photo-training-setup
```

`weiqi update` 只更新工作区干净的 Git 仓库，使用 fast-forward；遇到未提交修改、分叉或 detached HEAD 会停止该仓库更新，不会 reset、stash 或覆盖本地工作。

## 一键构建与发布

在宿主机执行一条命令即可完成更新、测试、构建和发布：

```bash
~/weiqi-build/weiqi-dev/container/setup.sh release
```

流程会先更新开发环境并检查/构建基础镜像（仅基础工具链定义变化时才会实际重建镜像），然后在同一个容器中串行执行：

1. 更新工作区 GitHub 项目（只允许干净仓库 fast-forward，不覆盖本地修改）
2. 安装依赖并运行 bot / worker 测试、TypeScript 编译
3. 构建 Web
4. 使用镜像内 Wine + Xvfb 构建 Windows x64 ZIP
5. 使用外置 Release keystore 构建并验证 Android APK
6. 校验所有产物后部署 Web Worker，并上传 APK / Windows ZIP 到现有 Cloudflare R2
7. 检查 `bot.weiqi.lol` 的版本和下载 API

任何更新、测试、编译、构建或产物校验失败都会停止流程，不进入发布阶段。Windows 使用现有 `/win` ZIP 分发格式，不另建安装包服务。

也可以在容器已经就绪时直接运行 `docker exec weiqi-dev weiqi release`。

镜像中的 `weiqi` 只是一个稳定的命令转发入口，实际逻辑位于 `/workspace/weiqi-dev/container/`。更新项目命令、构建脚本、发布脚本、`repos.tsv` 或 Android 辅助源码后，工作区同步即可生效，不需要重建镜像。只有修改 `container/Dockerfile` 中的基础系统或工具链定义时，才需要重新构建镜像。

### 发布凭据

首次运行 setup 时，会把旧 `weiqi-ops` 中现有的 `.env`、Release keystore 和签名属性文件复制到宿主机 `~/.config/weiqi-dev/` 下，并设置为仅当前用户可读写；容器只读挂载这些外部文件，不会把密钥写入镜像或项目仓库。后续请在该目录维护发布凭据。可通过 `WEIQI_RELEASE_ENV`、`WEIQI_RELEASE_SIGNING_DIR` 覆盖默认位置。

Cloudflare bot Worker 的源码和 Wrangler 配置由本仓库的 `container/bot/` 维护。发布时，Release 脚本在临时目录中复制 Worker 源码和配置，并将 `weiqi-bot/dist-web/` 组装为 `public/` 后部署；临时目录在流程结束时自动清理，不依赖额外的 `weiqi-bot-worker` 工作区目录。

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
- Android SDK/NDK 和 `weiqi-photo` 的训练依赖体积较大，按需安装到持久化卷，不塞进基础镜像。Wine、Xvfb 和 rclone 属于统一镜像的 Windows 打包及发布工具。Android 官方命令行工具当前按 x86_64 Linux 容器安装；ARM 主机需使用 amd64 容器平台构建 Android。
- 公开仓库可直接通过 HTTPS 克隆/拉取。 `weiqi-llm` 是私有仓库：宿主机需先配置 GitHub HTTPS 凭据，推荐使用权限为 600 的 `~/.git-credentials`。setup 会自动只读挂载该文件（也可通过 `WEIQI_GIT_CREDENTIALS=/path/to/file` 指定其他文件）；凭据不会进入镜像，也不会由容器写回。新机器只需配置一次凭据即可。
- Git 用户配置从宿主机只读挂载；请在宿主机配置 `user.name` / `user.email`，容器提交时沿用该身份。项目源码直接挂载自宿主机工作区。
- npm、pip、Android SDK 缓存及容器 HOME 使用命名卷。
- 不把项目 `.env`、Cloudflare 凭据、Agent 配置或其他部署密钥复制进镜像。
- Android Release 签名文件保存在宿主机 `~/.config/weiqi-dev/release-signing/`（`release.keystore` 和 `keystore.properties`），通过只读挂载提供给容器；不会进入镜像或 Git。可用 `WEIQI_RELEASE_SIGNING_DIR` 指定其他目录。

## 安全说明

不要将 Token 写入 Git remote URL、Dockerfile、镜像构建参数或仓库文件。部署凭据继续放在各项目仓库外的本地配置中。

## Android KataGo 编译

```bash
weiqi android-setup
weiqi katago-android-build          # 默认 KataGo v1.18.0
weiqi katago-android-build 1.18.0
```

Android 交叉编译固定使用 NDK `27.1.12297006`、Android API 24、`arm64-v8a` 和 OpenCL 后端。 `android-setup` 会把 NDK、固定提交的 Khronos OpenCL-Headers，以及由 NDK 编译的 ARM64 OpenCL 链接 stub 放在 Android SDK 持久化卷中。stub 只用于链接，不提供运行时 OpenCL 实现；运行时仍使用设备系统驱动或应用已有的 clvk。

KataGo 源码版本标签会先解析为固定 commit，再下载对应源码归档；编译不依赖 Git clone，也不把构建机的 Git 状态写入二进制。编译默认最多并行 2 个任务，产物写入 Android SDK 持久化卷下独立生成的目录（`/opt/android-sdk/weiqi-build-output/katago-android/`），不会覆盖项目 `jniLibs` 中的文件；只生成 `libkatago.so` 和 NDK 的 `libc++_shared.so`，不会下载、编译或替换 `libOpenCL.so`。当前不启用 `BUILD_DISTRIBUTED`，不安装 libzip，因此 GTP、分析和对局引擎可用，但不包含分布式训练数据写入功能。需要在 Android 设备上验证实际 OpenCL 运行效果；容器内只能验证交叉编译产物的 ELF 架构和动态依赖。
