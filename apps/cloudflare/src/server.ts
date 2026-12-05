import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { PROTOCOL_VERSION, type RpcMethod, type RpcRequest, type RpcResponse } from "@weiqi-dev/protocol";
import type { Env } from "./env.js";

function toolResult(value: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }]
  };
}

async function callAgent(env: Env, method: RpcMethod, params: Record<string, unknown>): Promise<unknown> {
  const id = crypto.randomUUID();
  const request: RpcRequest = {
    version: PROTOCOL_VERSION,
    type: "request",
    id,
    method,
    params
  };
  const bridgeId = env.DEVICE_BRIDGE.idFromName(env.DEFAULT_DEVICE_ID);
  const bridge = env.DEVICE_BRIDGE.get(bridgeId);
  const response = await bridge.fetch(new Request("https://device-bridge/rpc", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-WeiQi-Device-Id": env.DEFAULT_DEVICE_ID
    },
    body: JSON.stringify(request)
  }));
  const payload = await response.json() as RpcResponse | { error?: string };
  if (!response.ok) {
    throw new Error("Agent unavailable: " + ("error" in payload ? payload.error : response.statusText));
  }
  const rpc = payload as RpcResponse;
  if (!rpc.ok) throw new Error(rpc.error?.message ?? "Agent operation failed");
  return rpc.result;
}

export function createMcpServer(env: Env): McpServer {
  const server = new McpServer({
    name: "weiqi-dev",
    version: "0.1.0"
  });

  server.registerTool("device_info", {
    description: "Get the connected Go development server's basic information.",
    inputSchema: {}
  }, async () => toolResult(await callAgent(env, "device.info", {})));

  server.registerTool("workspace_list", {
    description: "List the configured Go development workspaces. Absolute server paths are not exposed.",
    inputSchema: {}
  }, async () => toolResult(await callAgent(env, "workspace.list", {})));

  server.registerTool("directory_list", {
    description: "List one directory inside a configured workspace. Returns relative entry paths and entry types; does not follow symbolic links. The path defaults to the workspace root.",
    inputSchema: {
      workspaceId: z.string().min(1).max(64),
      path: z.string().max(1024).default("."),
      maxEntries: z.number().int().min(1).max(1000).default(500)
    }
  }, async ({ workspaceId, path, maxEntries }) => toolResult(await callAgent(env, "directory.list", { workspaceId, path, maxEntries })));

  server.registerTool("file_read", {
    description: "Read a UTF-8 text file inside a configured workspace. Paths are relative to that workspace.",
    inputSchema: {
      workspaceId: z.string().min(1).max(64),
      path: z.string().min(1).max(1024)
    }
  }, async ({ workspaceId, path }) => toolResult(await callAgent(env, "file.read", { workspaceId, path })));

  server.registerTool("file_write", {
    description: "Write a UTF-8 text file inside a configured workspace. This operation is limited to 1 MB.",
    inputSchema: {
      workspaceId: z.string().min(1).max(64),
      path: z.string().min(1).max(1024),
      content: z.string().max(1_000_000)
    }
  }, async ({ workspaceId, path, content }) => toolResult(await callAgent(env, "file.write", { workspaceId, path, content })));

  server.registerTool("command_start", {
    description: "Start an executable directly (no shell) in a workspace. The Agent owner controls the executable-name allowlist in the Agent config; commands not listed there are rejected. A wildcard entry `*` allows all executables. The allowlist does not restrict arguments or script contents. Automatically waits up to 2.5 seconds and returns captured output, task state and task ID in the same call. Fast commands are therefore complete in one call. If state is still running, use task_wait only when you need more output or completion; do not call task_wait when state is already completed. Avoid separate task_status/task_output polling. task_wait, task_status and task_output are read-only observation operations, not new work. Execution is controlled by the Agent config.",
    inputSchema: {
      workspaceId: z.string().min(1).max(64),
      executable: z.string().min(1).max(80),
      args: z.array(z.string().max(4096)).max(100).default([]),
      cwd: z.string().max(1024).optional(),
      timeoutMs: z.number().int().min(1000).max(900000).optional()
    }
  }, async ({ workspaceId, executable, args, cwd, timeoutMs }) => toolResult(await callAgent(env, "command.start", {
    workspaceId, executable, args, ...(cwd === undefined ? {} : { cwd }), ...(timeoutMs === undefined ? {} : { timeoutMs })
  })));

  server.registerTool("task_status", {
    description: "Read-only observation of a command task state and exit code. Does not perform new work; prefer task_wait when waiting for output.",
    inputSchema: { taskId: z.string().uuid() }
  }, async ({ taskId }) => toolResult(await callAgent(env, "task.status", { taskId })));

  server.registerTool("task_output", {
    description: "Read-only observation of the next output chunk from a command task. Does not perform new work; prefer task_wait when waiting for output.",
    inputSchema: {
      taskId: z.string().uuid(),
      offset: z.number().int().min(0).default(0),
      limit: z.number().int().min(1).max(65536).default(16384)
    }
  }, async ({ taskId, offset, limit }) => toolResult(await callAgent(env, "task.output", { taskId, offset, limit })));

  server.registerTool("task_wait", {
    description: "Read-only observation: wait on the server for up to 60 seconds until a task fully finishes or the wait interval expires. Accumulates output while the task runs instead of returning on every output chunk. Returns task state, exit code, accumulated output after offset, nextOffset, totalBytes, truncation status, whether anything changed, and actual wait duration. This does not start new work. Call again with nextOffset only if more output is actually needed. Prefer one task_wait over repeated task_status/task_output polling.",
    inputSchema: {
      taskId: z.string().uuid(),
      offset: z.number().int().min(0).default(0),
      limit: z.number().int().min(1).max(65536).default(16384),
      waitMs: z.number().int().min(0).max(60000).default(60000)
    }
  }, async ({ taskId, offset, limit, waitMs }) => toolResult(await callAgent(env, "task.wait", { taskId, offset, limit, waitMs })));

  server.registerTool("task_cancel", {
    description: "Cancel a running command task.",
    inputSchema: { taskId: z.string().uuid() }
  }, async ({ taskId }) => toolResult(await callAgent(env, "task.cancel", { taskId })));

  return server;
}
