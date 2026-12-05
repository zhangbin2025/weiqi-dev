import { z } from "zod";

export const PROTOCOL_VERSION = 1 as const;
export const HEARTBEAT_INTERVAL_MS = 20_000;
export const HEARTBEAT_TIMEOUT_MS = 10_000;
export const AGENT_STALE_AFTER_MS = 60_000;
export const RPC_TIMEOUT_MS = 75_000;

export const RpcMethodSchema = z.enum([
  "device.info", "workspace.list", "directory.list", "file.read", "file.write",
  "command.start", "task.status", "task.output", "task.wait", "task.cancel"
]);

export const RpcRequestSchema = z.object({
  version: z.literal(PROTOCOL_VERSION),
  type: z.literal("request"),
  id: z.string().uuid(),
  method: RpcMethodSchema,
  params: z.record(z.string(), z.unknown()).default({})
});

export const RpcResponseSchema = z.object({
  version: z.literal(PROTOCOL_VERSION),
  type: z.literal("response"),
  id: z.string().uuid(),
  ok: z.boolean(),
  result: z.unknown().optional(),
  error: z.object({ code: z.string().max(80), message: z.string().max(1000) }).optional()
});

export const AgentHelloSchema = z.object({
  version: z.literal(PROTOCOL_VERSION),
  type: z.literal("hello"),
  deviceId: z.string().min(1).max(80),
  agentVersion: z.string().min(1).max(40)
});

export const AgentHelloAckSchema = z.object({
  version: z.literal(PROTOCOL_VERSION),
  type: z.literal("hello.ack"),
  deviceId: z.string().min(1).max(80)
});

export const AgentHeartbeatSchema = z.object({
  version: z.literal(PROTOCOL_VERSION),
  type: z.literal("heartbeat"),
  sentAt: z.number().int().nonnegative()
});

export const AgentHeartbeatAckSchema = z.object({
  version: z.literal(PROTOCOL_VERSION),
  type: z.literal("heartbeat.ack"),
  sentAt: z.number().int().nonnegative(),
  receivedAt: z.number().int().nonnegative()
});

export type RpcMethod = z.infer<typeof RpcMethodSchema>;
export type RpcRequest = z.infer<typeof RpcRequestSchema>;
export type RpcResponse = z.infer<typeof RpcResponseSchema>;
export type AgentHello = z.infer<typeof AgentHelloSchema>;
export type AgentHelloAck = z.infer<typeof AgentHelloAckSchema>;
export type AgentHeartbeat = z.infer<typeof AgentHeartbeatSchema>;
export type AgentHeartbeatAck = z.infer<typeof AgentHeartbeatAckSchema>;
