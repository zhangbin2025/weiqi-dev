import { describe, expect, it } from "vitest";
import { buildCommandEnvironment, summarizeCredentialOutput, TaskManager } from "./task-manager.js";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const createManager = (overrides: Partial<ConstructorParameters<typeof TaskManager>[0]> = {}) => new TaskManager({
  maxCommandMs: 5000,
  maxOutputBytes: 4096,
  ...overrides
});

async function waitForTerminal(manager: TaskManager, id: string): Promise<void> {
  for (let attempt = 0; attempt < 100 && manager.status(id).state === "running"; attempt++) await wait(10);
}

describe("buildCommandEnvironment", () => {
  it("passes Git credential configuration and proxy variables without leaking secrets", () => {
    const env = buildCommandEnvironment({
      PATH: "/usr/bin",
      HOME: "/home/ubuntu",
      GIT_CONFIG_COUNT: "2",
      GIT_CONFIG_KEY_0: "credential.helper",
      GIT_CONFIG_VALUE_0: "",
      GIT_CONFIG_KEY_1: "credential.helper",
      GIT_CONFIG_VALUE_1: "store --file=/opt/weiqi-home/.git-credentials",
      HTTP_PROXY: "http://172.18.0.1:1081",
      HTTPS_PROXY: "http://172.18.0.1:1081",
      ALL_PROXY: "http://172.18.0.1:1081",
      NO_PROXY: "localhost,127.0.0.1",
      http_proxy: "http://172.18.0.1:1081",
      https_proxy: "http://172.18.0.1:1081",
      all_proxy: "http://172.18.0.1:1081",
      no_proxy: "localhost,127.0.0.1",
      MCP_TOKEN: "must-not-leak",
      CLOUDFLARE_API_TOKEN: "must-not-leak"
    });

    expect(env).toMatchObject({
      GIT_CONFIG_COUNT: "2",
      GIT_CONFIG_KEY_0: "credential.helper",
      GIT_CONFIG_VALUE_0: "",
      GIT_CONFIG_KEY_1: "credential.helper",
      GIT_CONFIG_VALUE_1: "store --file=/opt/weiqi-home/.git-credentials",
      HTTP_PROXY: "http://172.18.0.1:1081",
      HTTPS_PROXY: "http://172.18.0.1:1081",
      ALL_PROXY: "http://172.18.0.1:1081",
      NO_PROXY: "localhost,127.0.0.1",
      http_proxy: "http://172.18.0.1:1081",
      https_proxy: "http://172.18.0.1:1081",
      all_proxy: "http://172.18.0.1:1081",
      no_proxy: "localhost,127.0.0.1"
    });
    expect(env).not.toHaveProperty("MCP_TOKEN");
    expect(env).not.toHaveProperty("CLOUDFLARE_API_TOKEN");
  });

  it("rejects incomplete or unreasonable indexed Git config", () => {
    expect(buildCommandEnvironment({
      GIT_CONFIG_COUNT: "2",
      GIT_CONFIG_KEY_0: "credential.helper",
      GIT_CONFIG_VALUE_0: "store",
      GIT_CONFIG_KEY_1: "credential.helper"
    })).not.toHaveProperty("GIT_CONFIG_COUNT");
    expect(buildCommandEnvironment({ GIT_CONFIG_COUNT: "101" })).not.toHaveProperty("GIT_CONFIG_COUNT");
  });
});

describe("summarizeCredentialOutput", () => {
  it("reports credential availability without exposing credential values", () => {
    const result = summarizeCredentialOutput(
      "protocol=https\\nhost=github.com\\nusername=private-user\\npassword=super-secret-token\\n"
    );
    expect(result).toEqual({ usernameAvailable: true, passwordAvailable: true });
    expect(JSON.stringify(result)).not.toContain("private-user");
    expect(JSON.stringify(result)).not.toContain("super-secret-token");
  });

  it("reports missing credentials safely", () => {
    expect(summarizeCredentialOutput("protocol=https\\nhost=github.com\\n"))
      .toEqual({ usernameAvailable: false, passwordAvailable: false });
  });
});

describe("TaskManager", () => {
  it("starts a process and captures output", async () => {
    const manager = createManager();
    const task = manager.start({ executable: "node", args: ["-e", "process.stdout.write('task-ok')"], cwd: process.cwd() });
    await waitForTerminal(manager, task.id);
    expect(manager.status(task.id).state).toBe("completed");
    expect(manager.output(task.id).text).toBe("task-ok");
  });

  it("allows arbitrary executables and Git subcommands", async () => {
    const manager = createManager();
    const shell = manager.start({ executable: "bash", args: ["-c", "printf shell-ok"], cwd: process.cwd() });
    await waitForTerminal(manager, shell.id);
    expect(manager.status(shell.id).state).toBe("completed");
    expect(manager.output(shell.id).text).toBe("shell-ok");

    const { mkdtemp, rm } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const cwd = await mkdtemp(join(tmpdir(), "weiqi-agent-git-policy-"));
    try {
      const init = manager.start({ executable: "git", args: ["init"], cwd });
      await waitForTerminal(manager, init.id);
      expect(manager.status(init.id).state).toBe("completed");

      for (const args of [["reset", "--hard"], ["clean", "-fd"], ["rebase", "--abort"], ["submodule", "status"]]) {
        const task = manager.start({ executable: "git", args, cwd });
        await waitForTerminal(manager, task.id);
        expect(manager.output(task.id).text).not.toContain("blocked by the Agent policy");
      }
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  });

  it("caps captured output without losing task completion", async () => {
    const manager = createManager({ maxOutputBytes: 128 });
    const task = manager.start({ executable: "node", args: ["-e", "process.stdout.write('x'.repeat(10000))"], cwd: process.cwd() });
    await waitForTerminal(manager, task.id);
    expect(manager.status(task.id)).toMatchObject({ state: "completed", outputBytes: 128, truncated: true });
  });

  it("enforces the concurrent task limit and supports cancellation", async () => {
    const manager = createManager({ maxConcurrentTasks: 1 });
    const task = manager.start({ executable: "node", args: ["-e", "setInterval(() => {}, 1000)"], cwd: process.cwd() });
    expect(() => manager.start({ executable: "node", args: ["-e", "0"], cwd: process.cwd() })).toThrow("concurrent task limit");
    expect(manager.cancel(task.id).state).toBe("cancelled");
    const cancelled = await manager.wait(task.id, 0, 4096, 1000);
    expect(cancelled.task.state).toBe("cancelled");
    expect(cancelled.task.exitCode).not.toBeNull();
  });

  it("terminates a task when its timeout expires", async () => {
    const manager = createManager({ maxCommandMs: 1000 });
    const task = manager.start({ executable: "node", args: ["-e", "setInterval(() => {}, 1000)"], cwd: process.cwd(), timeoutMs: 1000 });
    const timedOut = await manager.wait(task.id, 0, 4096, 3000);
    expect(timedOut.task.state).toBe("timed_out");
    expect(timedOut.task.exitCode).not.toBeNull();
  });

  it("batches output until the task finishes instead of waking on every chunk", async () => {
    const manager = createManager();
    const task = manager.start({
      executable: "node",
      args: ["-e", "setTimeout(() => process.stdout.write('first'), 50); setTimeout(() => process.stdout.write('second'), 250)"],
      cwd: process.cwd()
    });

    const observed = await manager.wait(task.id, 0, 4096, 1000);
    expect(observed.text).toBe("firstsecond");
    expect(observed.nextOffset).toBe(Buffer.byteLength("firstsecond"));
    expect(observed.task).toMatchObject({ state: "completed", exitCode: 0 });
    expect(observed.changed).toBe(true);
    expect(observed.waitedMs).toBeGreaterThanOrEqual(200);
  });

  it("returns accumulated output when the maximum wait interval expires", async () => {
    const manager = createManager();
    const task = manager.start({
      executable: "node",
      args: ["-e", "process.stdout.write('first'); setTimeout(() => process.stdout.write('second'), 60); setTimeout(() => {}, 1000)"],
      cwd: process.cwd()
    });

    const observed = await manager.wait(task.id, 0, 4096, 180);
    expect(observed.text).toBe("firstsecond");
    expect(observed.nextOffset).toBe(Buffer.byteLength("firstsecond"));
    expect(observed.task.state).toBe("running");
    expect(observed.changed).toBe(true);
    expect(observed.waitedMs).toBeGreaterThanOrEqual(150);
    manager.cancel(task.id);
    await waitForTerminal(manager, task.id);
  });

  it("returns changed=false after a quiet wait and wakes on cancellation", async () => {
    const manager = createManager();
    const task = manager.start({ executable: "node", args: ["-e", "setInterval(() => {}, 1000)"], cwd: process.cwd() });
    const quiet = await manager.wait(task.id, 0, 4096, 60);
    expect(quiet.changed).toBe(false);
    expect(quiet.task.state).toBe("running");
    manager.cancel(task.id);
    const cancelled = await manager.wait(task.id, 0, 4096, 1000);
    expect(cancelled.task.state).toBe("cancelled");
    expect(cancelled.task.exitCode).not.toBeNull();
    expect(cancelled.changed).toBe(true);
  });

  it("reports truncation through the combined wait result", async () => {
    const manager = createManager({ maxOutputBytes: 64 });
    const task = manager.start({ executable: "node", args: ["-e", "process.stdout.write('y'.repeat(1000))"], cwd: process.cwd() });
    const result = await manager.wait(task.id, 0, 4096, 1000);
    expect(result.truncated).toBe(true);
    expect(result.totalBytes).toBe(64);
    expect(result.text).toHaveLength(64);
  });
});
