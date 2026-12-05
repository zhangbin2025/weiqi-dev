import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { AgentConfigSchema } from "./config.js";
import { AgentDispatcher } from "./dispatcher.js";

const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

async function createDispatcher(overrides: Record<string, unknown> = {}) {
  const workspace = await mkdtemp(path.join(os.tmpdir(), "weiqi-dev-dispatch-"));
  temporary.push(workspace);
  const config = AgentConfigSchema.parse({
    workerUrl: "wss://example.workers.dev/agent/connect",
    deviceId: "test-device",
    token: "0123456789abcdef0123456789abcdef",
    workspaces: [{ id: "weiqi", path: workspace }],
    allowedCommands: ["node"],
    ...overrides
  });
  return AgentDispatcher.create(config);
}

describe("Agent RPC dispatcher", () => {
  it("serves device and workspace information", async () => {
    const dispatcher = await createDispatcher();
    const response = await dispatcher.handle({
      version: 1,
      type: "request",
      id: "8a8b2f3d-b8a5-4e51-9e0a-3b4df9a9a7c2",
      method: "device.info",
      params: {}
    });
    expect(response.ok).toBe(true);
  });

  it("lists workspace directories through the read-only RPC method", async () => {
    const dispatcher = await createDispatcher();
    const response = await dispatcher.handle({
      version: 1,
      type: "request",
      id: "8a8b2f3d-b8a5-4e51-9e0a-3b4df9a9a7c2",
      method: "directory.list",
      params: { workspaceId: "weiqi", path: "." }
    });
    expect(response.ok).toBe(true);
    expect(response.result).toMatchObject({ path: ".", entries: [], totalEntries: 0, truncated: false });
  });

  it("keeps command execution disabled by default", async () => {
    const dispatcher = await createDispatcher();
    const response = await dispatcher.handle({
      version: 1,
      type: "request",
      id: "8a8b2f3d-b8a5-4e51-9e0a-3b4df9a9a7c2",
      method: "command.start",
      params: { workspaceId: "weiqi", executable: "node", args: ["-e", "0"] }
    });
    expect(response.ok).toBe(false);
    expect(response.error?.message).toContain("disabled");
  });

  it("rejects executables that are not in the configured allowlist", async () => {
    const dispatcher = await createDispatcher({ enableCommandExecution: true, allowedCommands: ["git"] });
    const response = await dispatcher.handle({
      version: 1,
      type: "request",
      id: "8a8b2f3d-b8a5-4e51-9e0a-3b4df9a9a7c2",
      method: "command.start",
      params: { workspaceId: "weiqi", executable: "node", args: ["-e", "process.exit(0)"] }
    });
    expect(response.ok).toBe(false);
    expect(response.error?.message).toContain("allowedCommands");
  });

  it("allows every executable when the allowlist contains a wildcard", async () => {
    const dispatcher = await createDispatcher({ enableCommandExecution: true, allowedCommands: ["*"] });
    const response = await dispatcher.handle({
      version: 1,
      type: "request",
      id: "8a8b2f3d-b8a5-4e51-9e0a-3b4df9a9a7c2",
      method: "command.start",
      params: { workspaceId: "weiqi", executable: "node", args: ["-e", "process.stdout.write('wildcard-ok')"] }
    });
    expect(response.ok).toBe(true);
    expect(response.result).toMatchObject({ state: "completed", exitCode: 0, text: "wildcard-ok" });
  });

  it("exposes task.wait as a single status-and-incremental-output RPC", async () => {
    const dispatcher = await createDispatcher({ enableCommandExecution: true });
    const started = await dispatcher.handle({
      version: 1,
      type: "request",
      id: "8a8b2f3d-b8a5-4e51-9e0a-3b4df9a9a7c2",
      method: "command.start",
      params: { workspaceId: "weiqi", executable: "node", args: ["-e", "setTimeout(() => process.stdout.write('rpc-ok'), 50)"] }
    });
    expect(started.ok).toBe(true);
    expect(started.result).toMatchObject({ state: "completed", exitCode: 0, text: "rpc-ok", nextOffset: 6 });
    const taskId = (started.result as { id: string }).id;
    const observed = await dispatcher.handle({
      version: 1,
      type: "request",
      id: "8a8b2f3d-b8a5-4e51-9e0a-3b4df9a9a7c2",
      method: "task.wait",
      params: { taskId, offset: 0, limit: 4096, waitMs: 1000 }
    });
    expect(observed.ok).toBe(true);
    expect(observed.result).toMatchObject({ text: "rpc-ok", nextOffset: 6 });
    const completed = await dispatcher.handle({
      version: 1,
      type: "request",
      id: "8a8b2f3d-b8a5-4e51-9e0a-3b4df9a9a7c2",
      method: "task.wait",
      params: { taskId, offset: 6, limit: 4096, waitMs: 1000 }
    });
    expect(completed.ok).toBe(true);
    expect(completed.result).toMatchObject({ text: "", nextOffset: 6, task: { state: "completed", exitCode: 0 } });
  });

  it("rejects task.wait values outside the bounded wait contract", async () => {
    const dispatcher = await createDispatcher();
    const response = await dispatcher.handle({
      version: 1,
      type: "request",
      id: "8a8b2f3d-b8a5-4e51-9e0a-3b4df9a9a7c2",
      method: "task.wait",
      params: { taskId: "8a8b2f3d-b8a5-4e51-9e0a-3b4df9a9a7c2", waitMs: 70000 }
    });
    expect(response.ok).toBe(false);
    expect(response.error?.message).toContain("60000");
  });

  it("rejects malformed protocol messages", async () => {
    const dispatcher = await createDispatcher();
    const response = await dispatcher.handle({ version: 99, type: "request" });
    expect(response.ok).toBe(false);
    expect(response.error?.code).toBe("INVALID_REQUEST");
  });
});
