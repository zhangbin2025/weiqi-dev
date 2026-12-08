# weiqi-dev

围棋项目远程开发桥接服务。Agent 主动连接 Cloudflare Worker，为 MCP 客户端提供认证后的文件、构建、测试和任务管理能力。

Node.js 22+：`npm install`、`npm run typecheck`、`npm test`、`npm run build`。

Agent 配置放在仓库外，默认路径为 `/etc/weiqi-dev/agent.json`，也可通过 `WEIQI_DEV_CONFIG` 指定；可从 `apps/agent/agent.example.json` 复制后修改。配置文件权限必须为 `0600`。

命令执行默认关闭。使用者可在 Agent 配置中设置 `enableCommandExecution: true` 开启，并在 `allowedCommands` 数组中填写允许执行的程序名称（例如 `git`、`npm`、`node`）。白名单为空时所有命令都会被拒绝，Agent 启动时会告警；配置为 `["*"]` 则允许所有命令，Agent 启动时会明确告警。其他情况下程序名称按完整字符串精确匹配；白名单只限制可执行文件，不限制其参数或脚本内容。

Worker 使用仓库外的 `.dev.vars` 和 `wrangler.local.jsonc`（由示例复制）。工作目录、设备标识、域名、端口和访问来源由私有配置提供。凭据仅存本地受限文件或 Cloudflare Secrets。

## 统一开发环境

WeiQi 项目统一开发容器见 [`container/README.md`](container/README.md)，新机器从零安装请按 [`container/INSTALL.md`](container/INSTALL.md) 操作。宿主机安装 Docker Engine 和 Compose plugin 并准备好凭据后，可用一条命令初始化：

```bash
curl -fsSL https://raw.githubusercontent.com/zhangbin2025/weiqi-dev/main/container/bootstrap.sh | bash
```
