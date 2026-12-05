import { lstat, readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";

const WorkspaceConfigSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/),
  path: z.string().min(1).refine((value) => path.isAbsolute(value), "Workspace path must be absolute")
});

export const AgentConfigSchema = z.object({
  workerUrl: z.string().url(),
  deviceId: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/),
  token: z.string().min(32),
  workspaces: z.array(WorkspaceConfigSchema).min(1),
  enableCommandExecution: z.boolean().default(false),
  allowedCommands: z.array(z.string().min(1).max(80)).default([]),
  maxCommandMs: z.number().int().min(1000).max(900000).default(300000),
  maxOutputBytes: z.number().int().min(4096).max(5_000_000).default(1_000_000),
  maxConcurrentTasks: z.number().int().min(1).max(8).default(4)
}).superRefine((config, ctx) => {
  const url = new URL(config.workerUrl);
  if (url.username || url.password || url.hash || url.search || url.pathname !== "/agent/connect") {
    ctx.addIssue({ code: "custom", path: ["workerUrl"], message: "Worker URL must be the /agent/connect endpoint and must not contain credentials or a fragment" });
  }
  if (url.protocol !== "wss:" && !(url.protocol === "ws:" && ["localhost", "127.0.0.1"].includes(url.hostname))) {
    ctx.addIssue({ code: "custom", path: ["workerUrl"], message: "Worker URL must use wss; ws is allowed only for localhost" });
  }
  const ids = config.workspaces.map((workspace) => workspace.id);
  if (new Set(ids).size !== ids.length) {
    ctx.addIssue({ code: "custom", path: ["workspaces"], message: "Workspace IDs must be unique" });
  }
  if (new Set(config.allowedCommands).size !== config.allowedCommands.length) {
    ctx.addIssue({ code: "custom", path: ["allowedCommands"], message: "Allowed commands must be unique" });
  }
});

export type AgentConfig = z.infer<typeof AgentConfigSchema>;

export async function loadAgentConfig(configPath = process.env.WEIQI_DEV_CONFIG ?? "/etc/weiqi-dev/agent.json"): Promise<AgentConfig> {
  const absolutePath = path.resolve(configPath);
  const metadata = await lstat(absolutePath);
  if (metadata.isSymbolicLink() || !metadata.isFile()) {
    throw new Error("Agent config must be a regular file, not a symlink");
  }
  if ((metadata.mode & 0o077) !== 0) {
    throw new Error("Agent config permissions are too open; set the file mode to 0600");
  }
  const raw = await readFile(absolutePath, "utf8");
  const parsed = AgentConfigSchema.safeParse(JSON.parse(raw));
  if (!parsed.success) {
    throw new Error("Invalid Agent config: " + parsed.error.issues.map((issue) => issue.message).join("; "));
  }
  return parsed.data;
}
