import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createMcpHandler: vi.fn(),
  createMcpServer: vi.fn()
}));

vi.mock("agents/mcp/server", () => ({
  createMcpHandler: mocks.createMcpHandler
}));
vi.mock("./device-bridge.js", () => ({
  DeviceBridge: class DeviceBridge {}
}));
vi.mock("./server.js", () => ({
  createMcpServer: mocks.createMcpServer
}));

import worker from "./index.js";
import type { Env } from "./env.js";

const ORIGIN = "https://client.example.test";

function makeEnv(overrides: Partial<Env> = {}): Env {
  return {
    DEVICE_BRIDGE: {} as Env["DEVICE_BRIDGE"],
    MCP_ACCESS_TOKEN: "expected-token",
    AGENT_TOKEN: "agent-token",
    DEFAULT_DEVICE_ID: "test-device",
    MCP_ALLOWED_ORIGINS: "https://client.example.test",
    ...overrides
  };
}

const context = {} as ExecutionContext;

describe("MCP Worker CORS", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.createMcpServer.mockReturnValue({});
    mocks.createMcpHandler.mockReturnValue(async () =>
      new Response('{"jsonrpc":"2.0","result":{}}', {
        status: 200,
        headers: { "Content-Type": "application/json" }
      })
    );
  });

  it("allows configured browser origins to complete preflight without a bearer token", async () => {
    const response = await worker.fetch(new Request("https://worker.example.test/mcp", {
      method: "OPTIONS",
      headers: {
        Origin: ORIGIN,
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "authorization,content-type,mcp-protocol-version"
      }
    }), makeEnv(), context);

    expect(response.status).toBe(204);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(ORIGIN);
    expect(response.headers.get("Access-Control-Allow-Methods")).toContain("POST");
    expect(response.headers.get("Access-Control-Allow-Headers")?.toLowerCase()).toContain("authorization");
    expect(mocks.createMcpHandler).not.toHaveBeenCalled();
  });


  it("rejects preflight requests from unconfigured origins", async () => {
    const response = await worker.fetch(new Request("https://worker.example.test/mcp", {
      method: "OPTIONS",
      headers: { Origin: "https://attacker.example" }
    }), makeEnv(), context);

    expect(response.status).toBe(403);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });

  it("rejects browser origins when no origins are configured", async () => {
    const response = await worker.fetch(new Request("https://worker.example.test/mcp", {
      method: "OPTIONS",
      headers: { Origin: ORIGIN }
    }), makeEnv({ MCP_ALLOWED_ORIGINS: "" }), context);

    expect(response.status).toBe(403);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });

  it("keeps bearer authentication mandatory on the actual MCP request", async () => {
    const response = await worker.fetch(new Request("https://worker.example.test/mcp", {
      method: "POST",
      headers: {
        Origin: ORIGIN,
        "Content-Type": "application/json"
      },
      body: "{}"
    }), makeEnv(), context);

    expect(response.status).toBe(401);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(ORIGIN);
    expect(mocks.createMcpHandler).not.toHaveBeenCalled();
  });

  it("adds CORS headers to authenticated MCP responses", async () => {
    const response = await worker.fetch(new Request("https://worker.example.test/mcp", {
      method: "POST",
      headers: {
        Origin: ORIGIN,
        Authorization: "Bearer expected-token",
        "Content-Type": "application/json"
      },
      body: "{}"
    }), makeEnv(), context);

    expect(response.status).toBe(200);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(ORIGIN);
    expect(response.headers.get("Access-Control-Expose-Headers")?.toLowerCase()).toContain("mcp-session-id");
    expect(await response.text()).toContain("jsonrpc");
    expect(mocks.createMcpHandler).toHaveBeenCalledOnce();
    expect(mocks.createMcpHandler.mock.calls[0]?.[1]).toEqual({
      allowedOriginHostnames: ["client.example.test"]
    });
  });

  it("does not add CORS headers to non-browser MCP clients", async () => {
    const response = await worker.fetch(new Request("https://worker.example.test/mcp", {
      method: "POST",
      headers: {
        Authorization: "Bearer expected-token",
        "Content-Type": "application/json"
      },
      body: "{}"
    }), makeEnv(), context);

    expect(response.status).toBe(200);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });
});
