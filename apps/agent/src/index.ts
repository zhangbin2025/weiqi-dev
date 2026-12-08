import WebSocket from "ws";
import { HttpsProxyAgent } from "https-proxy-agent";
import {
  AgentHeartbeatAckSchema, AgentHelloAckSchema, HEARTBEAT_INTERVAL_MS,
  HEARTBEAT_TIMEOUT_MS, RpcRequestSchema, type RpcResponse
} from "@weiqi-dev/protocol";
import { loadAgentConfig } from "./config.js";
import { AgentDispatcher } from "./dispatcher.js";

const BACKOFF_MIN_MS = 1000;
const BACKOFF_MAX_MS = 30_000;
const HANDSHAKE_TIMEOUT_MS = 15_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function run(): Promise<void> {
  const config = await loadAgentConfig(process.argv[2]);
  if (config.enableCommandExecution && config.allowedCommands.length === 0) {
    process.stderr.write("[agent] WARNING: command execution is enabled but allowedCommands is empty; all command.start requests will be rejected. Configure allowedCommands in the Agent config file.\n");
  } else if (config.enableCommandExecution) {
    process.stdout.write(config.allowedCommands.includes("*")
      ? "[agent] WARNING: command allowlist is disabled; all executables are permitted.\n"
      : `[agent] command allowlist: ${config.allowedCommands.join(", ")}\n`);
  }
  const dispatcher = await AgentDispatcher.create(config);
  let stopping = false;
  process.once("SIGINT", () => { stopping = true; });
  process.once("SIGTERM", () => { stopping = true; });

  let backoff = BACKOFF_MIN_MS;
  const proxyUrl = process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy;
  const proxyAgent = proxyUrl ? new HttpsProxyAgent(proxyUrl) : undefined;
  if (proxyUrl) process.stdout.write("[agent] WebSocket proxy enabled\n");
  while (!stopping) {
    await new Promise<void>((resolve) => {
      const socket = new WebSocket(config.workerUrl, {
        headers: {
          Authorization: "Bearer " + config.token,
          "X-WeiQi-Device-Id": config.deviceId
        },
        handshakeTimeout: 15_000,
        maxPayload: 1_000_000,
        agent: proxyAgent
      });
      let helloAccepted = false;
      let settled = false;
      let heartbeatTimer: ReturnType<typeof setInterval> | undefined;
      let handshakeTimer: ReturnType<typeof setTimeout> | undefined;
      let heartbeatTimeout: ReturnType<typeof setTimeout> | undefined;
      let heartbeatSentAt: number | undefined;

      const log = (event: string, detail?: string) => {
        process.stdout.write(`[agent] ${new Date().toISOString()} device=${config.deviceId} ${event}${detail ? " " + detail : ""}\n`);
      };
      const cleanup = () => {
        if (heartbeatTimer) clearInterval(heartbeatTimer);
        if (handshakeTimer) clearTimeout(handshakeTimer);
        if (heartbeatTimeout) clearTimeout(heartbeatTimeout);
      };
      const finish = (reason: string) => {
        if (settled) return;
        settled = true;
        cleanup();
        log("disconnected", reason);
        resolve();
      };
      const sendHeartbeat = () => {
        if (socket.readyState !== WebSocket.OPEN || !helloAccepted || heartbeatSentAt !== undefined) return;
        const sentAt = Date.now();
        heartbeatSentAt = sentAt;
        try {
          socket.send(JSON.stringify({ version: 1, type: "heartbeat", sentAt }));
          heartbeatTimeout = setTimeout(() => {
            if (heartbeatSentAt === sentAt) {
              log("heartbeat_timeout", "closing stale connection");
              socket.terminate();
            }
          }, HEARTBEAT_TIMEOUT_MS);
        } catch {
          socket.terminate();
        }
      };

      socket.once("open", () => {
        log("connected", "awaiting hello.ack");
        handshakeTimer = setTimeout(() => {
          if (!helloAccepted) {
            log("handshake_timeout", "closing connection");
            socket.terminate();
          }
        }, HANDSHAKE_TIMEOUT_MS);
        socket.send(JSON.stringify({
          version: 1, type: "hello", deviceId: config.deviceId, agentVersion: "0.1.0"
        }));
      });

      socket.on("message", async (data) => {
        let message: unknown;
        try {
          message = JSON.parse(data.toString());
        } catch {
          socket.close(1003, "Invalid JSON");
          return;
        }
        const ack = AgentHelloAckSchema.safeParse(message);
        if (ack.success) {
          if (ack.data.deviceId !== config.deviceId) socket.close(1008, "Device mismatch");
          else if (!helloAccepted) {
            helloAccepted = true;
            if (handshakeTimer) clearTimeout(handshakeTimer);
            backoff = BACKOFF_MIN_MS;
            log("ready", "heartbeat=20s timeout=10s");
            heartbeatTimer = setInterval(sendHeartbeat, HEARTBEAT_INTERVAL_MS);
          }
          return;
        }
        const heartbeatAck = AgentHeartbeatAckSchema.safeParse(message);
        if (heartbeatAck.success) {
          if (heartbeatSentAt !== heartbeatAck.data.sentAt) return;
          heartbeatSentAt = undefined;
          if (heartbeatTimeout) clearTimeout(heartbeatTimeout);
          heartbeatTimeout = undefined;
          return;
        }
        if (!helloAccepted) {
          socket.close(1008, "Agent handshake required");
          return;
        }
        const request = RpcRequestSchema.safeParse(message);
        if (!request.success) {
          socket.close(1003, "Invalid RPC request");
          return;
        }
        try {
          const response: RpcResponse = await dispatcher.handle(request.data);
          if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(response));
        } catch (error) {
          log("rpc_error", error instanceof Error ? error.message : String(error));
          const response: RpcResponse = {
            version: 1, type: "response", id: request.data.id, ok: false,
            error: { code: "INTERNAL_ERROR", message: "Agent request failed" }
          };
          if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(response));
        }
      });
      socket.once("error", (error) => finish(error.message));
      socket.once("close", (code, reason) => finish(`code=${code} reason=${reason.toString()}`));
    });
    if (!stopping) {
      logReconnect(config.deviceId, backoff);
      await sleep(backoff);
      backoff = Math.min(backoff * 2, BACKOFF_MAX_MS);
    }
  }
}

function logReconnect(deviceId: string, delay: number): void {
  process.stdout.write(`[agent] ${new Date().toISOString()} device=${deviceId} reconnect_in_ms=${delay}\n`);
}

run().catch((error: unknown) => {
  process.stderr.write((error instanceof Error ? error.stack : String(error)) + "\n");
  process.exitCode = 1;
});
