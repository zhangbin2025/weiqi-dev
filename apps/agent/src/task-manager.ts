import { spawn, spawnSync, type ChildProcessByStdio } from "node:child_process";
import type { Readable } from "node:stream";
import { randomUUID } from "node:crypto";
import { appendFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

export type TaskState = "running" | "completed" | "failed" | "cancelled" | "timed_out";

interface TaskRecord {
  id: string;
  state: TaskState;
  command: string;
  args: string[];
  cwd: string;
  createdAt: string;
  updatedAt: string;
  exitCode: number | null;
  output: Buffer;
  truncated: boolean;
  child: ChildProcessByStdio<null, Readable, Readable> | null;
  timer: NodeJS.Timeout | null;
  killTimer: NodeJS.Timeout | null;
  waiters: Set<() => void>;
}

export interface TaskObservation {
  task: TaskSummary;
  text: string;
  nextOffset: number;
  totalBytes: number;
  truncated: boolean;
  changed: boolean;
  waitedMs: number;
}

export interface TaskSummary {
  id: string;
  state: TaskState;
  command: string;
  args: string[];
  cwd: string;
  createdAt: string;
  updatedAt: string;
  exitCode: number | null;
  outputBytes: number;
  truncated: boolean;
}

function signalProcessTree(child: ChildProcessByStdio<null, Readable, Readable>, signal: NodeJS.Signals): void {
  if (process.platform !== "win32" && child.pid !== undefined) {
    try { process.kill(-child.pid, signal); return; } catch { /* fall back to the direct child */ }
  }
  child.kill(signal);
}

const COMMAND_ENV_KEYS = [
  "PATH", "HOME", "USER", "LOGNAME", "LANG", "LC_ALL", "TMPDIR",
  "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY",
  "http_proxy", "https_proxy", "all_proxy", "no_proxy",
  "GIT_TERMINAL_PROMPT"
] as const;

/** Build a deliberately restricted environment for Agent-launched commands. */
export function buildCommandEnvironment(source: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const key of COMMAND_ENV_KEYS) {
    if (source[key] !== undefined) env[key] = source[key];
  }
  const rawCount = source.GIT_CONFIG_COUNT;
  if (rawCount !== undefined && /^(0|[1-9]\d*)$/.test(rawCount)) {
    const count = Number(rawCount);
    if (Number.isSafeInteger(count) && count <= 100) {
      let complete = true;
      for (let index = 0; index < count; index++) {
        const keyName = `GIT_CONFIG_KEY_${index}`;
        const valueName = `GIT_CONFIG_VALUE_${index}`;
        if (source[keyName] === undefined || source[valueName] === undefined) {
          complete = false;
          break;
        }
        env[keyName] = source[keyName];
        env[valueName] = source[valueName];
      }
      if (complete) env.GIT_CONFIG_COUNT = String(count);
    }
  }
  return env;
}

/** Summarize credential helper output without ever returning credential values. */
export function summarizeCredentialOutput(output: string): { usernameAvailable: boolean; passwordAvailable: boolean } {
  const fields = new Map<string, string>();
  for (const line of output.split(/\r?\n/)) {
    const separator = line.indexOf("=");
    if (separator > 0) fields.set(line.slice(0, separator), line.slice(separator + 1));
  }
  return {
    usernameAvailable: Boolean(fields.get("username")),
    passwordAvailable: Boolean(fields.get("password"))
  };
}

/**
 * Probe the exact environment and working directory used for a Git push.
 * Only safe booleans/counts are returned; credential values are never logged.
 */
function gitPushCredentialDiagnostic(cwd: string, env: NodeJS.ProcessEnv): string {
  const remote = spawnSync("git", ["remote", "get-url", "origin"], {
    cwd, env, encoding: "utf8", timeout: 3000, stdio: ["ignore", "pipe", "ignore"]
  });
  const remoteUrl = remote.status === 0 ? remote.stdout.trim() : "";
  let hostname = "";
  try {
    hostname = new URL(remoteUrl).hostname;
  } catch {
    return "[agent git push diagnostic] origin is not an HTTPS URL; credential preflight skipped\n";
  }
  if (!hostname) return "[agent git push diagnostic] origin URL has no hostname; credential preflight skipped\n";

  const helpers = spawnSync("git", ["config", "--get-all", "credential.helper"], {
    cwd, env, encoding: "utf8", timeout: 3000, stdio: ["ignore", "pipe", "ignore"]
  });
  const helperCount = helpers.status === 0
    ? helpers.stdout.split(/\r?\n/).filter(Boolean).length
    : 0;
  const probe = spawnSync("git", ["credential", "fill"], {
    cwd, env, encoding: "utf8", timeout: 3000,
    input: `protocol=https\nhost=${hostname}\n\n`,
    stdio: ["pipe", "pipe", "ignore"]
  });
  const summary = summarizeCredentialOutput(probe.status === 0 ? probe.stdout : "");
  return `[agent git push diagnostic] host=${hostname} helperCount=${helperCount} credentialFillExit=${probe.status ?? "error"} usernameAvailable=${summary.usernameAvailable} passwordAvailable=${summary.passwordAvailable}\n`;
}

function validateCommand(args: string[]): void {
  if (args.some((arg) => typeof arg !== "string" || arg.includes("\u0000"))) {
    throw new Error("Command arguments must be plain strings without NUL bytes");
  }
}

export class TaskManager {
  private readonly tasks = new Map<string, TaskRecord>();
  private readonly maxCommandMs: number;
  private readonly maxOutputBytes: number;
  private readonly maxConcurrentTasks: number;
  private readonly maxRetainedTasks: number;

  constructor(options: { maxCommandMs: number; maxOutputBytes: number; maxConcurrentTasks?: number; maxRetainedTasks?: number }) {
    this.maxCommandMs = options.maxCommandMs;
    this.maxOutputBytes = options.maxOutputBytes;
    this.maxConcurrentTasks = options.maxConcurrentTasks ?? 4;
    this.maxRetainedTasks = options.maxRetainedTasks ?? 100;
  }

  start(options: { executable: string; args: string[]; cwd: string; timeoutMs?: number }): TaskSummary {
    validateCommand(options.args);
    const running = [...this.tasks.values()].filter((task) => task.state === "running").length;
    if (running >= this.maxConcurrentTasks) throw new Error("Maximum concurrent task limit reached");
    if (this.tasks.size >= this.maxRetainedTasks) {
      const completedId = [...this.tasks.values()].find((task) => task.state !== "running")?.id;
      if (!completedId) throw new Error("Maximum retained task limit reached");
      this.tasks.delete(completedId);
    }
    const timeoutMs = Math.min(Math.max(options.timeoutMs ?? this.maxCommandMs, 1000), this.maxCommandMs);
    const id = randomUUID();
    const now = new Date().toISOString();
    const commandEnv = buildCommandEnvironment(process.env);
    const isGitPush = /(^|\/)git$/.test(options.executable) && options.args.some((arg) => arg === "push");
    const diagnostic = isGitPush ? gitPushCredentialDiagnostic(options.cwd, commandEnv) : "";
    if (diagnostic) {
      const logLine = `[agent] ${new Date().toISOString()} ${diagnostic}`;
      try {
        appendFileSync(path.join(homedir(), ".config/weiqi-dev/agent.log"), logLine, { encoding: "utf8" });
      } catch (error) {
        process.stderr.write(`[agent] failed to append Git push diagnostic to agent.log: ${error instanceof Error ? error.message : "unknown error"}\\n`);
      }
      process.stdout.write(logLine);
    }
    const child = spawn(options.executable, options.args, {
      cwd: options.cwd,
      shell: false,
      windowsHide: true,
      detached: process.platform !== "win32",
      stdio: ["ignore", "pipe", "pipe"],
      env: commandEnv
    });
    const record: TaskRecord = {
      id,
      state: "running",
      command: options.executable,
      args: [...options.args],
      cwd: options.cwd,
      createdAt: now,
      updatedAt: now,
      exitCode: null,
      output: Buffer.from(diagnostic, "utf8"),
      truncated: false,
      child,
      timer: null,
      killTimer: null,
      waiters: new Set()
    };
    this.tasks.set(id, record);
    const append = (chunk: Buffer): void => {
      const remaining = this.maxOutputBytes - record.output.length;
      if (remaining > 0) {
        record.output = Buffer.concat([record.output, chunk.subarray(0, remaining)]);
      }
      if (chunk.length > remaining) record.truncated = true;
      record.updatedAt = new Date().toISOString();
      this.notify(record);
    };
    child.stdout.on("data", append);
    child.stderr.on("data", append);
    child.once("error", () => this.finish(record, "failed", null));
    child.once("close", (code, signal) => {
      if (record.state === "running") {
        this.finish(record, code === 0 ? "completed" : "failed", code ?? (signal ? -1 : null));
        return;
      }
      if (record.state === "timed_out" || record.state === "cancelled") {
        record.exitCode = code ?? (signal ? -1 : null);
        record.updatedAt = new Date().toISOString();
        record.child = null;
        if (record.killTimer) clearTimeout(record.killTimer);
        this.notify(record);
      }
    });
    record.timer = setTimeout(() => {
      if (record.state === "running") {
        record.state = "timed_out";
        record.updatedAt = new Date().toISOString();
        this.notify(record);
        signalProcessTree(child, "SIGTERM");
        record.killTimer = setTimeout(() => {
          if (child.exitCode === null && child.signalCode === null) signalProcessTree(child, "SIGKILL");
        }, 1500);
        record.killTimer.unref();
      }
    }, timeoutMs);
    record.timer.unref();
    return this.summary(record);
  }

  status(id: string): TaskSummary {
    return this.summary(this.get(id));
  }

  output(id: string, offset = 0, limit = 16_384): { text: string; nextOffset: number; totalBytes: number; truncated: boolean } {
    const task = this.get(id);
    const safeOffset = Math.max(0, Math.min(offset, task.output.length));
    const safeLimit = Math.max(1, Math.min(limit, 65_536));
    const end = Math.min(task.output.length, safeOffset + safeLimit);
    return {
      text: task.output.subarray(safeOffset, end).toString("utf8"),
      nextOffset: end,
      totalBytes: task.output.length,
      truncated: task.truncated
    };
  }

  async wait(id: string, offset = 0, limit = 16_384, waitMs = 60_000): Promise<TaskObservation> {
    const task = this.get(id);
    const safeOffset = Math.max(0, Math.floor(offset));
    const safeWaitMs = Math.min(Math.max(Math.floor(waitMs), 0), 60_000);
    const startedAt = Date.now();
    // Batch output until the task exits or the bounded wait interval expires.
    const isReady = (): boolean => task.state !== "running" && task.child === null;

    if (!isReady() && safeWaitMs > 0) {
      await new Promise<void>((resolve) => {
        let timer: NodeJS.Timeout | undefined;
        const finish = (): void => {
          if (timer) clearTimeout(timer);
          task.waiters.delete(checkReady);
          resolve();
        };
        const checkReady = (): void => {
          if (isReady()) finish();
        };
        task.waiters.add(checkReady);
        timer = setTimeout(finish, safeWaitMs);
        // Recheck after subscribing so output or completion cannot be missed.
        checkReady();
      });
    }

    const output = this.output(id, safeOffset, limit);
    return {
      task: this.summary(task),
      ...output,
      changed: output.nextOffset > safeOffset || (task.state !== "running" && task.child === null),
      waitedMs: Date.now() - startedAt
    };
  }

  cancel(id: string): TaskSummary {
    const task = this.get(id);
    if (task.state === "running") {
      task.state = "cancelled";
      if (task.timer) clearTimeout(task.timer);
      task.updatedAt = new Date().toISOString();
      this.notify(task);
      const child = task.child;
      if (child) {
        signalProcessTree(child, "SIGTERM");
        task.killTimer = setTimeout(() => {
          if (child.exitCode === null && child.signalCode === null) signalProcessTree(child, "SIGKILL");
        }, 1500);
        task.killTimer.unref();
      }
    }
    return this.summary(task);
  }

  private get(id: string): TaskRecord {
    const task = this.tasks.get(id);
    if (!task) throw new Error("Unknown task: " + id);
    return task;
  }

  private finish(task: TaskRecord, state: TaskState, exitCode: number | null): void {
    if (task.state !== "running") return;
    task.state = state;
    task.exitCode = exitCode;
    task.updatedAt = new Date().toISOString();
    if (task.timer) clearTimeout(task.timer);
    if (task.killTimer) clearTimeout(task.killTimer);
    task.child = null;
    this.notify(task);
  }

  private notify(task: TaskRecord): void {
    for (const waiter of [...task.waiters]) waiter();
  }

  private summary(task: TaskRecord): TaskSummary {
    return {
      id: task.id,
      state: task.state,
      command: task.command,
      args: [...task.args],
      cwd: task.cwd,
      createdAt: task.createdAt,
      updatedAt: task.updatedAt,
      exitCode: task.exitCode,
      outputBytes: task.output.length,
      truncated: task.truncated
    };
  }
}
