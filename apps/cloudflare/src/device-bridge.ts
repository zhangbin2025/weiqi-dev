import { DurableObject } from "cloudflare:workers";
import {
  AgentHeartbeatSchema, AgentHelloSchema, AGENT_STALE_AFTER_MS,
  PROTOCOL_VERSION, RPC_TIMEOUT_MS, RpcRequestSchema, RpcResponseSchema,
  type RpcResponse
} from "@weiqi-dev/protocol";

interface SocketAttachment {
  deviceId: string;
  lastHeartbeatAt: number;
}
interface PendingRequest {
  socket: WebSocket;
  resolve: (response: RpcResponse) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export class DeviceBridge extends DurableObject {
  private readonly pending = new Map<string, PendingRequest>();

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/connect") return this.acceptAgentConnection(request);
    if (url.pathname === "/rpc" && request.method === "POST") return this.rpc(request);
    if (url.pathname === "/status") {
      const now = Date.now();
      const onlineDevices: string[] = [];
      for (const socket of this.ctx.getWebSockets()) {
        const attachment = socket.deserializeAttachment() as SocketAttachment | null;
        if (attachment && now - attachment.lastHeartbeatAt <= AGENT_STALE_AFTER_MS && socket.readyState === WebSocket.OPEN) {
          onlineDevices.push(attachment.deviceId);
        } else {
          try { socket.close(1012, "Agent heartbeat expired"); } catch { /* already closed */ }
        }
      }
      return Response.json({ online: onlineDevices.length > 0, deviceIds: onlineDevices });
    }
    return new Response("Not found", { status: 404 });
  }

  private async acceptAgentConnection(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("WebSocket upgrade required", { status: 426 });
    }
    const deviceId = request.headers.get("X-WeiQi-Device-Id") ?? "";
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/.test(deviceId)) {
      return new Response("Invalid device ID", { status: 400 });
    }
    for (const existing of this.ctx.getWebSockets()) {
      const attachment = existing.deserializeAttachment() as SocketAttachment | null;
      if (attachment?.deviceId === deviceId) {
        try { existing.close(1012, "Replaced by a newer Agent connection"); } catch { /* already closed */ }
      }
    }
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ deviceId, lastHeartbeatAt: Date.now() } satisfies SocketAttachment);
    return new Response(null, { status: 101, webSocket: client });
  }

  private async rpc(request: Request): Promise<Response> {
    let raw: unknown;
    try { raw = await request.json(); } catch {
      return Response.json({ error: "Invalid JSON" }, { status: 400 });
    }
    const parsed = RpcRequestSchema.safeParse(raw);
    if (!parsed.success) return Response.json({ error: "Invalid RPC request" }, { status: 400 });
    const deviceId = request.headers.get("X-WeiQi-Device-Id") ?? "";
    const now = Date.now();
    const socket = this.ctx.getWebSockets().find((candidate) => {
      const attachment = candidate.deserializeAttachment() as SocketAttachment | null;
      return attachment?.deviceId === deviceId &&
        now - attachment.lastHeartbeatAt <= AGENT_STALE_AFTER_MS &&
        candidate.readyState === WebSocket.OPEN;
    });
    if (!socket) return Response.json({ error: "Agent is offline or heartbeat expired" }, { status: 503 });

    try {
      const response = await new Promise<RpcResponse>((resolve, reject) => {
        const timer = setTimeout(() => {
          this.pending.delete(parsed.data.id);
          reject(new Error("Agent request timed out after " + RPC_TIMEOUT_MS + "ms"));
        }, RPC_TIMEOUT_MS);
        this.pending.set(parsed.data.id, { socket, resolve, reject, timer });
        try { socket.send(JSON.stringify(parsed.data)); } catch (error) {
          clearTimeout(timer);
          this.pending.delete(parsed.data.id);
          reject(error instanceof Error ? error : new Error("WebSocket send failed"));
        }
      });
      return Response.json(response);
    } catch (error) {
      return Response.json({ error: error instanceof Error ? error.message : "Agent request failed" }, { status: 504 });
    }
  }

  async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const text = typeof message === "string" ? message : new TextDecoder().decode(message);
    let raw: unknown;
    try { raw = JSON.parse(text); } catch {
      socket.close(1003, "Invalid JSON");
      return;
    }
    const attachment = socket.deserializeAttachment() as SocketAttachment | null;
    const hello = AgentHelloSchema.safeParse(raw);
    if (hello.success) {
      if (!attachment || hello.data.deviceId !== attachment.deviceId) {
        socket.close(1008, "Device identity mismatch");
        return;
      }
      socket.serializeAttachment({ ...attachment, lastHeartbeatAt: Date.now() } satisfies SocketAttachment);
      socket.send(JSON.stringify({ version: PROTOCOL_VERSION, type: "hello.ack", deviceId: attachment.deviceId }));
      return;
    }
    const heartbeat = AgentHeartbeatSchema.safeParse(raw);
    if (heartbeat.success) {
      if (!attachment) {
        socket.close(1008, "Agent handshake required");
        return;
      }
      const receivedAt = Date.now();
      socket.serializeAttachment({ ...attachment, lastHeartbeatAt: receivedAt } satisfies SocketAttachment);
      socket.send(JSON.stringify({
        version: PROTOCOL_VERSION, type: "heartbeat.ack",
        sentAt: heartbeat.data.sentAt, receivedAt
      }));
      return;
    }
    const response = RpcResponseSchema.safeParse(raw);
    if (!response.success) {
      socket.close(1003, "Invalid Agent response");
      return;
    }
    const pending = this.pending.get(response.data.id);
    if (!pending || pending.socket !== socket) return;
    clearTimeout(pending.timer);
    this.pending.delete(response.data.id);
    pending.resolve(response.data);
  }

  async webSocketClose(socket: WebSocket): Promise<void> {
    const attachment = socket.deserializeAttachment() as SocketAttachment | null;
    const prefix = attachment?.deviceId ?? "Agent";
    for (const [id, pending] of this.pending) {
      if (pending.socket !== socket) continue;
      clearTimeout(pending.timer);
      pending.reject(new Error(prefix + " connection closed"));
      this.pending.delete(id);
    }
  }

  async webSocketError(socket: WebSocket): Promise<void> {
    await this.webSocketClose(socket);
  }
}
