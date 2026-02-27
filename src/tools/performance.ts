import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { CentreonClient } from "../centreon-client.js";

function toolResult(text: string, isError = false) {
  return { content: [{ type: "text" as const, text }], isError };
}

export function registerPerformanceTools(
  server: McpServer,
  client: CentreonClient,
): void {
  // ── Get Service Metrics ───────────────────────────────────────────────
  server.tool(
    "get_service_metrics",
    "Get the list of performance metrics available for a specific service. Use this to discover metric names before fetching time-series data.",
    {
      host_id: z.number().describe("Centreon host ID"),
      service_id: z.number().describe("Centreon service ID"),
    },
    async ({ host_id, service_id }) => {
      try {
        const data = await client.get(
          `monitoring/hosts/${host_id}/services/${service_id}/metrics`,
        );

        return toolResult(JSON.stringify(data, null, 2));
      } catch (error) {
        return toolResult(
          `Error fetching metrics for service ${service_id} on host ${host_id}: ${error}`,
          true,
        );
      }
    },
  );

  // ── Get Metrics Data ──────────────────────────────────────────────────
  server.tool(
    "get_metrics_data",
    "Get time-series performance data for a specific metric of a service. Use get_service_metrics first to discover available metric names.",
    {
      host_id: z.number().describe("Centreon host ID"),
      service_id: z.number().describe("Centreon service ID"),
      metric_name: z
        .string()
        .describe(
          "Metric name as returned by get_service_metrics (e.g., 'rta', 'pl', 'load1')",
        ),
      start: z
        .string()
        .optional()
        .describe(
          "Start of the time range in ISO 8601 format (e.g., 2024-01-15T00:00:00Z). Defaults to 24 hours ago.",
        ),
      end: z
        .string()
        .optional()
        .describe(
          "End of the time range in ISO 8601 format (e.g., 2024-01-15T23:59:59Z). Defaults to now.",
        ),
    },
    async ({ host_id, service_id, metric_name, start, end }) => {
      const params: Record<string, string> = {};

      if (start) {
        params["start"] = start;
      }
      if (end) {
        params["end"] = end;
      }

      try {
        const data = await client.get(
          `monitoring/hosts/${host_id}/services/${service_id}/metrics/${encodeURIComponent(metric_name)}/performance`,
          Object.keys(params).length > 0 ? params : undefined,
        );

        return toolResult(JSON.stringify(data, null, 2));
      } catch (error) {
        return toolResult(
          `Error fetching metric data for '${metric_name}' on service ${service_id} / host ${host_id}: ${error}`,
          true,
        );
      }
    },
  );
}
