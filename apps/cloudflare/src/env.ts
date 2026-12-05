import type { DeviceBridge } from "./device-bridge.js";

export interface Env {
  DEVICE_BRIDGE: DurableObjectNamespace<DeviceBridge>;
  MCP_ACCESS_TOKEN: string;
  AGENT_TOKEN: string;
  DEFAULT_DEVICE_ID: string;
  MCP_ALLOWED_ORIGINS?: string;
}
