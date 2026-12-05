import { createMcpHandler } from "agents/mcp/server";
import { DeviceBridge } from "./device-bridge.js";
import type { Env } from "./env.js";
import { createMcpServer } from "./server.js";
import { hasBearerToken } from "./security.js";

const DEFAULT_MCP_ALLOWED_ORIGINS: string[] = [];

function jsonError(message: string, status: number, origin?: string | null, env?: Env): Response {
  const response = Response.json({ error: message }, { status });
  return origin && env && isAllowedMcpOrigin(origin, env)
    ? withCors(response, origin)
    : response;
}

function allowedMcpOrigins(env: Env): Set<string> {
  const configured = env.MCP_ALLOWED_ORIGINS
    ?.split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
  return new Set(configured?.length ? configured : DEFAULT_MCP_ALLOWED_ORIGINS);
}

function isAllowedMcpOrigin(origin: string, env: Env): boolean {
  return allowedMcpOrigins(env).has(origin);
}

function corsHeaders(origin: string): Headers {
  return new Headers({
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": [
      "Authorization",
      "Content-Type",
      "MCP-Protocol-Version",
      "Mcp-Session-Id",
      "Last-Event-ID",
      "Mcp-Method",
      "Mcp-Name"
    ].join(", "),
    "Access-Control-Expose-Headers": [
      "Mcp-Session-Id",
      "MCP-Protocol-Version",
      "WWW-Authenticate"
    ].join(", "),
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  });
}

function withCors(response: Response, origin: string): Response {
  const headers = new Headers(response.headers);
  for (const [name, value] of corsHeaders(origin)) {
    headers.set(name, value);
  }
  const vary = response.headers.get("Vary");
  if (vary && !vary.toLowerCase().split(",").map((value) => value.trim()).includes("origin")) {
    headers.set("Vary", `${vary}, Origin`);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

const worker = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/health" && request.method === "GET") {
      return Response.json({ name: "weiqi-dev", status: "ok" });
    }

    if (url.pathname === "/agent/connect" && request.method === "GET") {
      if (!hasBearerToken(request, env.AGENT_TOKEN)) return jsonError("Unauthorized", 401);
      const deviceId = request.headers.get("X-WeiQi-Device-Id") ?? "";
      if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/.test(deviceId)) return jsonError("Invalid device ID", 400);
      const id = env.DEVICE_BRIDGE.idFromName(deviceId);
      const bridge = env.DEVICE_BRIDGE.get(id);
      return bridge.fetch(new Request("https://device-bridge/connect", {
        method: "GET",
        headers: {
          Upgrade: "websocket",
          "X-WeiQi-Device-Id": deviceId
        }
      }));
    }

    if (url.pathname === "/mcp") {
      const origin = request.headers.get("Origin");
      if (request.method === "OPTIONS") {
        if (!origin || !isAllowedMcpOrigin(origin, env)) {
          return jsonError("Origin not allowed", 403);
        }
        return new Response(null, { status: 204, headers: corsHeaders(origin) });
      }
      if (origin && !isAllowedMcpOrigin(origin, env)) {
        return jsonError("Origin not allowed", 403);
      }
      if (!hasBearerToken(request, env.MCP_ACCESS_TOKEN)) {
        return jsonError("Unauthorized", 401, origin, env);
      }
      const allowedOriginHostnames = [...allowedMcpOrigins(env)].flatMap((value) => {
        try {
          const parsed = new URL(value);
          return parsed.protocol === "http:" || parsed.protocol === "https:" ? [parsed.hostname] : [];
        } catch {
          return [];
        }
      });
      const handler = createMcpHandler(() => createMcpServer(env), {
        allowedOriginHostnames: [...new Set(allowedOriginHostnames)]
      });
      const response = await handler(request, env, ctx);
      return origin ? withCors(response, origin) : response;
    }

    return jsonError("Not found", 404);
  }
};

export { DeviceBridge };
export default worker;
