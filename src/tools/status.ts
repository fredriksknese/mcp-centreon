import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { CentreonClient } from "../centreon-client.js";

function toolResult(text: string, isError = false) {
  return { content: [{ type: "text" as const, text }], isError };
}

export function registerStatusTools(
  server: McpServer,
  client: CentreonClient,
): void {
  // ── Get Platform Status ───────────────────────────────────────────────
  server.tool(
    "get_platform_status",
    "Get platform-level statistics for the Centreon monitoring system: total host and service counts broken down by state.",
    {},
    async () => {
      try {
        const data = (await client.get("platform/statistics")) as {
          hosts?: {
            total?: number;
            up?: number;
            down?: number;
            unreachable?: number;
            pending?: number;
            acknowledged?: number;
            in_downtime?: number;
            [key: string]: unknown;
          };
          services?: {
            total?: number;
            ok?: number;
            warning?: number;
            critical?: number;
            unknown?: number;
            pending?: number;
            acknowledged?: number;
            in_downtime?: number;
            [key: string]: unknown;
          };
          [key: string]: unknown;
        };

        const summary = {
          hosts: {
            total: data.hosts?.total,
            up: data.hosts?.up,
            down: data.hosts?.down,
            unreachable: data.hosts?.unreachable,
            pending: data.hosts?.pending,
            acknowledged: data.hosts?.acknowledged,
            in_downtime: data.hosts?.in_downtime,
          },
          services: {
            total: data.services?.total,
            ok: data.services?.ok,
            warning: data.services?.warning,
            critical: data.services?.critical,
            unknown: data.services?.unknown,
            pending: data.services?.pending,
            acknowledged: data.services?.acknowledged,
            in_downtime: data.services?.in_downtime,
          },
        };

        return toolResult(JSON.stringify(summary, null, 2));
      } catch (error) {
        return toolResult(
          `Error fetching platform statistics: ${error}`,
          true,
        );
      }
    },
  );

  // ── Get Poller List ───────────────────────────────────────────────────
  server.tool(
    "get_poller_list",
    "List Centreon pollers and remote servers with their connectivity status from the platform topology.",
    {},
    async () => {
      try {
        const data = (await client.get("platform/topology")) as {
          result?: Array<{
            id?: number;
            name?: string;
            address?: string;
            type?: string;
            parent?: { id: number; name: string } | null;
            is_running?: boolean;
            is_connected?: boolean;
            version?: string | null;
            latency?: number | null;
            [key: string]: unknown;
          }>;
          [key: string]: unknown;
        };

        const pollers = (Array.isArray(data.result) ? data.result : []).map(
          (p) => ({
            id: p.id,
            name: p.name,
            address: p.address,
            type: p.type,
            parent: p.parent,
            is_running: p.is_running,
            is_connected: p.is_connected,
            version: p.version,
            latency: p.latency,
          }),
        );

        return toolResult(
          JSON.stringify({ pollers }, null, 2),
        );
      } catch (error) {
        return toolResult(
          `Error fetching platform topology: ${error}`,
          true,
        );
      }
    },
  );
}
