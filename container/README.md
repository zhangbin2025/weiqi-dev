# WeiQi Container

统一的 WeiQi 开发环境。项目源码放在宿主机工作区并挂载进容器；Docker 镜像只固化变化较少的操作系统、语言运行时、编译工具和通用系统依赖，项目命令和项目清单始终从挂载的 GitHub 工作区读取。缓存由命名卷管理，容器重建不会删除源码或缓存。

## 首次部署

宿主机需要预先安装并启动 Docker Engine 和 Docker Compose plugin。Linux/macOS 可在终端执行；Windows 建议通过启用 Docker Desktop 集成的 WSL2 发行版执行。公开仓库无需 GitHub 授权；私有仓库按下文显式提供凭据。新机器可执行：

```bash
curl -fsSL https://raw.githubusercontent.com/zhangbin2025/weiqi-dev/main/container/bootstrap-clean.sh | bash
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
weiqi shell
```

`container/setup.sh` 会自动安装 `weiqi-dev`、`weiqi-worker` 与 `weiqi-bot` 依赖，并执行 Agent/Worker/TypeScript 编译、静态资源校验、Web/CLI 构建、Windows x64 打包、Android Release 签名校验、三个 Cloudflare Worker 的 dry-run、Cloudflare 身份验证和 R2 读写验证。生产部署仍由各项目自己的 deploy 命令执行，不会在环境安装时自动发布生产版本。

`weiqi update` 只更新工作区干净的 Git 仓库，使用 fast-forward；遇到未提交修改、分叉或 detached HEAD 会停止该仓库更新，不会 reset、stash 或覆盖本地工作。

## 项目职责边界

每个项目独立维护自己的依赖、测试、编译、构建、发布和部署流程。项目之间不再由 `weiqi-dev` 统一编排；需要发布哪个项目，就进入该项目目录执行它自己的发布/部署命令。

镜像中的 `weiqi` 只是一个稳定的命令转发入口，实际逻辑位于 `/workspace/weiqi-dev/container/`。更新 `weiqi` 命令或 `repos.tsv` 后，工作区同步即可生效，不需要重建镜像。只有修改 `container/Dockerfile` 中的基础系统或通用工具链定义时，才需要重新构建镜像。

## 当前项目清单

- `weiqi-dev`
- `weiqi-worker`
- `weiqi-bot`（依赖同级 `weiqi-worker`）
- `weiqi-proxy`
- `weiqi-assets`
- `weiqi-photo`
- `weiqi-llm`（Private GitHub 仓库；需要宿主机提供 GitHub 读取凭据）

## 共享 Cloudflare 凭据

宿主机统一使用 `~/.config/weiqi-dev/.env`（权限 `600`），不放进任何项目仓库。首次运行 `container/setup.sh` 时，会从现有 `weiqi-llm/.env`、`weiqi-proxy/.env`、`weiqi-bot/.env` 中仅迁移以下变量；共享文件里已有的值优先，不会覆盖：

- `CLOUDFLARE_API_TOKEN`
- `CLOUDFLARE_ACCOUNT_ID`
- `R2_ACCESS_KEY_ID`
- `R2_SECRET_ACCESS_KEY`
- `R2_ACCOUNT_ID`

容器将该文件只读挂载到 `/run/secrets/cloudflare.env`。部署脚本只加载自己需要的变量；R2 S3 密钥不会传给只需要 Cloudflare API Token 的 Wrangler 部署进程。各项目原有 `.env` 不会自动删除，确认迁移成功后再自行清理旧副本。

可通过宿主机环境变量 `WEIQI_CLOUDFLARE_ENV_FILE` 指定其他共享文件路径。

## 环境边界

- 基础镜像固定 Ubuntu 24.04、Node.js 22.22.2、Python 3.12、OpenJDK 17；包含 Git、SSH client、jq、编译工具链、CMake 等通用工具。
- Android Command-line Tools、SDK Platform、Build Tools、NDK 和固定版本的 Khronos OpenCL-Headers 由 `container/setup.sh` 自动安装到持久化卷，并接受许可证；KataGo Android 编译使用 `weiqi-bot` 已有的 ARM64 OpenCL 库作为链接输入，不需要手动准备 OpenCL 文件或运行 sdkmanager。`weiqi-photo` 的训练依赖仅在重新训练模型时需要，常规 Web 构建直接使用仓库签入的 ONNX 模型。Android 官方命令行工具当前要求 x86_64 Linux 容器；ARM 主机使用 amd64 容器平台。
- 公开仓库可直接通过 HTTPS 克隆/拉取。 `weiqi-llm` 是私有仓库：宿主机需先配置 GitHub HTTPS 凭据，推荐使用权限为 600 的 `~/.git-credentials`。setup 会自动只读挂载该文件（也可通过 `WEIQI_GIT_CREDENTIALS=/path/to/file` 指定其他文件）；凭据不会进入镜像，也不会由容器写回。新机器只需配置一次凭据即可。
- Git 用户配置从宿主机只读挂载；请在宿主机配置 `user.name` / `user.email`，容器提交时沿用该身份。项目源码直接挂载自宿主机工作区。
- npm、pip、Android SDK 缓存及容器 HOME 使用命名卷。
- 不把项目 `.env`、Cloudflare 凭据、签名密钥、Agent 配置或其他部署密钥复制进镜像。

## 安全说明

不要将 Token 写入 Git remote URL、Dockerfile、镜像构建参数或仓库文件。部署凭据由各项目按自己的部署方式管理，并继续放在项目仓库外的本地安全配置中。
