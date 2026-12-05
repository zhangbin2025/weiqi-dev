# weiqi-dev

围棋项目远程开发桥接服务。Agent 主动连接 Cloudflare Worker，为 MCP 客户端提供认证后的文件、构建、测试和任务管理能力。

Node.js 22+：`npm install`、`npm run typecheck`、`npm test`、`npm run build`。

Agent 配置放仓库外；Worker 使用 `.dev.vars` 和 `wrangler.local.jsonc`（由示例复制）。工作目录、设备标识、域名、端口和访问来源由私有配置提供。凭据仅存本地受限文件或 Cloudflare Secrets。
