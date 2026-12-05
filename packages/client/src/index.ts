import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

export interface WeiqiDevClientOptions {
  endpoint: string;
  accessToken: string;
  clientName?: string;
}

export async function connectWeiqiDev(options: WeiqiDevClientOptions): Promise<Client> {
  const endpoint = new URL(options.endpoint);
  const localHttp = endpoint.protocol === "http:" && ["localhost", "127.0.0.1"].includes(endpoint.hostname);
  if (endpoint.protocol !== "https:" && !localHttp) {
    throw new Error("The MCP endpoint must use HTTPS outside localhost");
  }
  const client = new Client({
    name: options.clientName ?? "weiqi-dev-host",
    version: "0.1.0"
  });
  const transport = new StreamableHTTPClientTransport(endpoint, {
    requestInit: {
      headers: {
        Authorization: "Bearer " + options.accessToken
      }
    }
  });
  try {
    await client.connect(transport);
    return client;
  } catch (error) {
    await client.close().catch(() => undefined);
    throw error;
  }
}

export async function listWeiqiDevTools(client: Client) {
  const result = await client.listTools();
  return result.tools.map((tool) => ({
    name: tool.name,
    description: tool.description ?? "",
    inputSchema: tool.inputSchema
  }));
}

export async function callWeiqiDevTool(client: Client, name: string, args: Record<string, unknown>) {
  return client.callTool({ name, arguments: args });
}
