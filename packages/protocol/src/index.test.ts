import { describe, expect, it } from "vitest";
import {
  AgentHeartbeatAckSchema, AgentHeartbeatSchema, AgentHelloSchema,
  HEARTBEAT_INTERVAL_MS, HEARTBEAT_TIMEOUT_MS, AGENT_STALE_AFTER_MS,
  RPC_TIMEOUT_MS, RpcRequestSchema, RpcResponseSchema
} from "./index.js";

describe("Worker-Agent protocol", () => {
  it("accepts a versioned request with a UUID correlation id", () => {
    expect(RpcRequestSchema.safeParse({
      version: 1, type: "request",
      id: "8a8b2f3d-b8a5-4e51-9e0a-3b4df9a9a7c2",
      method: "device.info", params: {}
    }).success).toBe(true);
  });

  it("rejects unknown protocol versions", () => {
    expect(RpcRequestSchema.safeParse({
      version: 2, type: "request",
      id: "8a8b2f3d-b8a5-4e51-9e0a-3b4df9a9a7c2", method: "device.info"
    }).success).toBe(false);
  });

  it("validates response correlation ids and status", () => {
    expect(RpcResponseSchema.safeParse({
      version: 1, type: "response",
      id: "8a8b2f3d-b8a5-4e51-9e0a-3b4df9a9a7c2",
      ok: true, result: { online: true }
    }).success).toBe(true);
  });

  it("validates the Agent handshake", () => {
    expect(AgentHelloSchema.safeParse({
      version: 1, type: "hello", deviceId: "test-device", agentVersion: "0.1.0"
    }).success).toBe(true);
  });

  it("validates heartbeat messages and their correlated acknowledgements", () => {
    const sentAt = Date.now();
    expect(AgentHeartbeatSchema.safeParse({ version: 1, type: "heartbeat", sentAt }).success).toBe(true);
    expect(AgentHeartbeatAckSchema.safeParse({
      version: 1, type: "heartbeat.ack", sentAt, receivedAt: sentAt + 2
    }).success).toBe(true);
    expect(AgentHeartbeatAckSchema.safeParse({
      version: 1, type: "heartbeat.ack", sentAt: "wrong", receivedAt: sentAt
    }).success).toBe(false);
  });

  it("keeps heartbeat and RPC timeout budgets ordered for 60-second task waits", () => {
    expect(HEARTBEAT_INTERVAL_MS).toBe(20_000);
    expect(HEARTBEAT_TIMEOUT_MS).toBeLessThan(HEARTBEAT_INTERVAL_MS);
    expect(AGENT_STALE_AFTER_MS).toBeGreaterThan(HEARTBEAT_INTERVAL_MS + HEARTBEAT_TIMEOUT_MS);
    expect(RPC_TIMEOUT_MS).toBeGreaterThan(60_000);
  });
});
