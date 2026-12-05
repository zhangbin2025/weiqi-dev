import { describe, expect, it, vi } from "vitest";
import type { Client } from "@modelcontextprotocol/client";
import { callWeiqiDevTool, connectWeiqiDev, listWeiqiDevTools } from "./index.js";

describe("weiqi-dev MCP client adapter", () => {
  it("maps MCP tools to host-neutral tool definitions", async () => {
    const fakeClient = {
      listTools: vi.fn().mockResolvedValue({
        tools: [
          { name: "file_read", description: "Read a workspace file", inputSchema: { type: "object" } },
          { name: "device_info", inputSchema: { type: "object" } }
        ]
      })
    } as unknown as Client;
    await expect(listWeiqiDevTools(fakeClient)).resolves.toEqual([
      { name: "file_read", description: "Read a workspace file", inputSchema: { type: "object" } },
      { name: "device_info", description: "", inputSchema: { type: "object" } }
    ]);
  });

  it("forwards tool calls without modifying the argument object", async () => {
    const result = { content: [{ type: "text", text: "ok" }] };
    const callTool = vi.fn().mockResolvedValue(result);
    const fakeClient = { callTool } as unknown as Client;
    const args = { workspaceId: "weiqi-bot", path: "README.md" };
    await expect(callWeiqiDevTool(fakeClient, "file_read", args)).resolves.toBe(result);
    expect(callTool).toHaveBeenCalledWith({ name: "file_read", arguments: args });
  });

  it("rejects non-HTTPS remote endpoints before connecting", async () => {
    await expect(connectWeiqiDev({
      endpoint: "http://remote.example/mcp",
      accessToken: "not-a-real-token"
    })).rejects.toThrow("HTTPS");
  });
});
