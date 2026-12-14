import { randomUUID } from "node:crypto";
import { appendFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { RpcRequestSchema, type RpcResponse } from "@weiqi-dev/protocol";
import type { AgentConfig } from "./config.js";
import { TaskManager } from "./task-manager.js";
import { findWorkspace, listWorkspaceDirectory, readWorkspaceFile, resolveWorkspacePath, resolveWorkspaces, writeWorkspaceFile, type ResolvedWorkspace } from "./workspaces.js";

const INITIAL_COMMAND_WAIT_MS = 2500;

export class AgentDispatcher {
  private readonly workspaces: ResolvedWorkspace[];
  private readonly tasks: TaskManager;
  private readonly config: AgentConfig;

  private constructor(config: AgentConfig, workspaces: ResolvedWorkspace[]) {
    this.config = config;
    this.workspaces = workspaces;
    this.tasks = new TaskManager({
      maxCommandMs: config.maxCommandMs,
      maxOutputBytes: config.maxOutputBytes,
      maxConcurrentTasks: config.maxConcurrentTasks
    });
  }

  static async create(config: AgentConfig): Promise<AgentDispatcher> {
    return new AgentDispatcher(config, await resolveWorkspaces(config.workspaces));
  }

  async handle(raw: unknown): Promise<RpcResponse> {
    const parsed = RpcRequestSchema.safeParse(raw);
    if (!parsed.success) {
      return {
        version: 1,
        type: "response",
        id: randomUUID(),
        ok: false,
        error: { code: "INVALID_REQUEST", message: "Request did not match the Worker-Agent protocol" }
      };
    }
    const request = parsed.data;
    try {
      const result = await this.dispatch(request.method, request.params);
      return { version: 1, type: "response", id: request.id, ok: true, result };
    } catch (error) {
      return {
        version: 1,
        type: "response",
        id: request.id,
        ok: false,
        error: {
          code: "AGENT_OPERATION_FAILED",
          message: error instanceof Error ? error.message.slice(0, 1000) : "Unknown Agent error"
        }
      };
    }
  }

  private async dispatch(method: string, params: Record<string, unknown>): Promise<unknown> {
    switch (method) {
      case "device.info":
        return {
          deviceId: this.config.deviceId,
          agentVersion: "0.1.0",
          platform: process.platform,
          nodeVersion: process.version,
          workspaceCount: this.workspaces.length
        };
      case "workspace.list":
        return this.workspaces.map((workspace) => ({ id: workspace.id }));
      case "directory.list": {
        const workspace = findWorkspace(this.workspaces, this.stringParam(params, "workspaceId"));
        const relativePath = typeof params.path === "string" && params.path.length > 0 ? params.path : ".";
        const maxEntries = typeof params.maxEntries === "number" ? params.maxEntries : 500;
        return listWorkspaceDirectory(workspace, relativePath, maxEntries);
      }
      case "file.read": {
        const workspace = findWorkspace(this.workspaces, this.stringParam(params, "workspaceId"));
        return {
          path: this.stringParam(params, "path"),
          content: await readWorkspaceFile(workspace, this.stringParam(params, "path"))
        };
      }
      case "file.write": {
        const workspace = findWorkspace(this.workspaces, this.stringParam(params, "workspaceId"));
        const relativePath = this.stringParam(params, "path");
        const content = this.stringParam(params, "content");
        await writeWorkspaceFile(workspace, relativePath, content);
        return { path: relativePath, written: true, bytes: Buffer.byteLength(content, "utf8") };
      }
      case "command.start": {
        if (!this.config.enableCommandExecution) throw new Error("Command execution is disabled in Agent config");
        const workspace = findWorkspace(this.workspaces, this.stringParam(params, "workspaceId"));
        const cwdInput = typeof params.cwd === "string" && params.cwd.length > 0 ? params.cwd : ".";
        const cwd = await resolveWorkspacePath(workspace, cwdInput);
        const executable = this.stringParam(params, "executable");
        if (!this.config.allowedCommands.includes("*") && !this.config.allowedCommands.includes(executable)) {
          throw new Error(`Command is not in Agent allowedCommands: ${executable}`);
        }
        if (!Array.isArray(params.args) || !params.args.every((item) => typeof item === "string")) {
          throw new Error("Command args must be an array of strings");
        }
        const args = params.args as string[];
        // Log command metadata only; argument values may contain secrets.
        const executableName = path.basename(executable);
        const gitPushCandidate =
          (executableName === "git" && args.some((arg) => arg === "push")) ||
          (["sh", "bash", "zsh"].includes(executableName) && args.some((arg) => /\bgit\s+push\b/.test(arg)));
        const commandLog = "[agent command.start] " + new Date().toISOString() + " executable=" + executableName + " argsCount=" + args.length + " gitPushCandidate=" + gitPushCandidate + "\n";
        try {
          appendFileSync(path.join(homedir(), ".config/weiqi-dev/agent.log"), commandLog, { encoding: "utf8" });
        } catch (error) {
          process.stderr.write("[agent] failed to append command.start diagnostic: " + (error instanceof Error ? error.message : "unknown error") + "\n");
        }
        process.stdout.write(commandLog);
        if (params.timeoutMs !== undefined && (typeof params.timeoutMs !== "number" || !Number.isInteger(params.timeoutMs))) {
          throw new Error("timeoutMs must be an integer");
        }
        const timeoutMs = typeof params.timeoutMs === "number" ? params.timeoutMs : undefined;
        const task = this.tasks.start({ executable, args, cwd, ...(timeoutMs === undefined ? {} : { timeoutMs }) });
        // Fast inspection commands usually finish immediately. Return their output
        // in this same RPC so the model does not need a second task_wait decision.
        // Long-running commands remain asynchronous and can still be awaited later.
        const observation = await this.tasks.wait(task.id, 0, 65_536, INITIAL_COMMAND_WAIT_MS);
        return {
          ...observation.task,
          text: observation.text,
          nextOffset: observation.nextOffset,
          totalBytes: observation.totalBytes,
          changed: observation.changed,
          waitedMs: observation.waitedMs
        };
      }
      case "task.status":
        return this.tasks.status(this.stringParam(params, "taskId"));
      case "task.output": {
        const offset = typeof params.offset === "number" ? params.offset : 0;
        const limit = typeof params.limit === "number" ? params.limit : 16_384;
        return this.tasks.output(this.stringParam(params, "taskId"), offset, limit);
      }
      case "task.wait": {
        const offset = typeof params.offset === "number" ? params.offset : 0;
        const limit = typeof params.limit === "number" ? params.limit : 16_384;
        const waitMs = typeof params.waitMs === "number" ? params.waitMs : 60_000;
        if (!Number.isInteger(offset) || offset < 0) throw new Error("offset must be a non-negative integer");
        if (!Number.isInteger(limit) || limit < 1 || limit > 65_536) throw new Error("limit must be an integer between 1 and 65536");
        if (!Number.isInteger(waitMs) || waitMs < 0 || waitMs > 60_000) throw new Error("waitMs must be an integer between 0 and 60000");
        return this.tasks.wait(this.stringParam(params, "taskId"), offset, limit, waitMs);
      }
      case "task.cancel":
        return this.tasks.cancel(this.stringParam(params, "taskId"));
      default:
        throw new Error("Unsupported Agent operation");
    }
  }

  private stringParam(params: Record<string, unknown>, key: string): string {
    const value = params[key];
    if (typeof value !== "string") throw new Error("Missing or invalid parameter: " + key);
    return value;
  }
}
