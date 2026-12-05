import { mkdtemp, rm, symlink, writeFile, chmod } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { AgentConfigSchema, loadAgentConfig } from "./config.js";

const temporary: string[] = [];
async function makeDirectory() {
  const directory = await mkdtemp(path.join(os.tmpdir(), "weiqi-dev-config-"));
  temporary.push(directory);
  return directory;
}
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

const validConfig = {
  workerUrl: "wss://example.workers.dev/agent/connect",
  deviceId: "test-device",
  token: "0123456789abcdef0123456789abcdef",
  workspaces: [{ id: "weiqi", path: "/srv/weiqi" }]
};

describe("Agent configuration", () => {
  it("keeps remote command execution disabled unless explicitly enabled", () => {
    const parsed = AgentConfigSchema.parse(validConfig);
    expect(parsed.enableCommandExecution).toBe(false);
    expect(parsed.allowedCommands).toEqual([]);
    expect(parsed.maxConcurrentTasks).toBe(4);
  });

  it("accepts a user-defined executable allowlist and rejects duplicate entries", () => {
    expect(AgentConfigSchema.parse({ ...validConfig, allowedCommands: ["git", "npm"] }).allowedCommands).toEqual(["git", "npm"]);
    expect(AgentConfigSchema.safeParse({ ...validConfig, allowedCommands: ["git", "git"] }).success).toBe(false);
  });

  it("rejects insecure remote transport and non-absolute workspace paths", () => {
    expect(AgentConfigSchema.safeParse({ ...validConfig, workerUrl: "ws://remote.example/agent/connect" }).success).toBe(false);
    expect(AgentConfigSchema.safeParse({ ...validConfig, workspaces: [{ id: "weiqi", path: "../weiqi" }] }).success).toBe(false);
  });

  it("loads an owner-only regular config file", async () => {
    const directory = await makeDirectory();
    const configPath = path.join(directory, "agent.json");
    await writeFile(configPath, JSON.stringify(validConfig), { mode: 0o600 });
    await chmod(configPath, 0o600);
    expect((await loadAgentConfig(configPath)).deviceId).toBe("test-device");
  });

  it("rejects readable-by-group or symlinked config files", async () => {
    const directory = await makeDirectory();
    const configPath = path.join(directory, "agent.json");
    const linkPath = path.join(directory, "agent-link.json");
    await writeFile(configPath, JSON.stringify(validConfig), { mode: 0o644 });
    await chmod(configPath, 0o644);
    await expect(loadAgentConfig(configPath)).rejects.toThrow("permissions are too open");
    await symlink(configPath, linkPath);
    await expect(loadAgentConfig(linkPath)).rejects.toThrow("symlink");
  });
});
