#!/usr/bin/env node

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CentreonClient } from "./centreon-client.js";
import { registerHostTools } from "./tools/hosts.js";
import { registerServiceTools } from "./tools/services.js";
import { registerAlertTools } from "./tools/alerts.js";
import { registerPerformanceTools } from "./tools/performance.js";
import { registerStatusTools } from "./tools/status.js";

function getConfig() {
  const host = process.env.CENTREON_HOST;
  const username = process.env.CENTREON_USERNAME || "admin";
  const password = process.env.CENTREON_PASSWORD;

  if (!host || !password) {
    console.error(
      "Missing required environment variables: CENTREON_HOST, CENTREON_PASSWORD",
    );
    process.exit(1);
  }

  return {
    host,
    username,
    password,
    allowSelfSigned: process.env.CENTREON_ALLOW_SELF_SIGNED !== "false",
  };
}

async function main() {
  const config = getConfig();
  const client = new CentreonClient(config);

  const server = new McpServer({
    name: "centreon",
    version: "1.0.0",
  });

  registerHostTools(server, client);
  registerServiceTools(server, client);
  registerAlertTools(server, client);
  registerPerformanceTools(server, client);
  registerStatusTools(server, client);

  const transport = new StdioServerTransport();
  await server.connect(transport);

  console.error("Centreon MCP server running");
}

main().catch((error) => {
  console.error("Fatal error:", error);
  process.exit(1);
});
