import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { CentreonClient } from "../centreon-client.js";

// Host states: 0=Up, 1=Down, 2=Unreachable, 4=Pending
const HOST_STATES: Record<number, string> = {
  0: "Up",
  1: "Down",
  2: "Unreachable",
  4: "Pending",
};

// Service states: 0=Ok, 1=Warning, 2=Critical, 3=Unknown, 4=Pending
const SERVICE_STATES: Record<number, string> = {
  0: "Ok",
  1: "Warning",
  2: "Critical",
  3: "Unknown",
  4: "Pending",
};

function mapState(
  type: "host" | "service",
  state: number,
): string {
  const map = type === "host" ? HOST_STATES : SERVICE_STATES;
  return map[state] ?? `Unknown(${state})`;
}

function toolResult(text: string, isError = false) {
  return { content: [{ type: "text" as const, text }], isError };
}

export function registerAlertTools(
  server: McpServer,
  client: CentreonClient,
): void {
  // ── List Events ───────────────────────────────────────────────────────
  server.tool(
    "list_events",
    "List recent monitoring events and alerts in Centreon. Filter by host, state, or check type.",
    {
      page: z.number().optional().default(1).describe("Page number"),
      limit: z
        .number()
        .optional()
        .default(50)
        .describe("Results per page (default: 50)"),
      host_name: z
        .string()
        .optional()
        .describe("Filter events for a specific host name"),
      host_group_name: z
        .string()
        .optional()
        .describe("Filter events for hosts in a specific host group"),
      service_group_name: z
        .string()
        .optional()
        .describe("Filter events for services in a specific service group"),
      states: z
        .array(
          z.enum(["ok", "up", "warning", "down", "critical", "unreachable", "unknown", "pending"]),
        )
        .optional()
        .describe("Filter by states (host or service states)"),
      type: z
        .enum(["soft", "hard"])
        .optional()
        .describe(
          "Check type filter: soft (problem not confirmed) or hard (confirmed problem)",
        ),
    },
    async ({
      page,
      limit,
      host_name,
      host_group_name,
      service_group_name,
      states,
      type,
    }) => {
      const params: Record<string, string> = {
        page: String(page),
        limit: String(limit),
      };

      if (host_name) {
        params["search[host.name]"] = host_name;
      }
      if (host_group_name) {
        params["search[hostgroup.name]"] = host_group_name;
      }
      if (service_group_name) {
        params["search[servicegroup.name]"] = service_group_name;
      }
      if (states && states.length > 0) {
        params["states"] = states.join(",");
      }
      if (type) {
        params["type"] = type;
      }

      try {
        const data = (await client.get("monitoring/events", params)) as {
          result?: Array<{
            id?: number;
            host_id?: number;
            host_name?: string;
            service_id?: number | null;
            service_display_name?: string | null;
            state?: number;
            state_type?: string;
            output?: string;
            last_update?: string;
            event_time?: string;
            [key: string]: unknown;
          }>;
          meta?: { page: number; limit: number; total: number };
        };

        const events = (data.result ?? []).map((e) => ({
          id: e.id,
          host_id: e.host_id,
          host_name: e.host_name,
          service_id: e.service_id,
          service_display_name: e.service_display_name,
          type: e.service_id ? "service" : "host",
          state: mapState(
            e.service_id ? "service" : "host",
            e.state ?? -1,
          ),
          state_code: e.state,
          state_type: e.state_type,
          output: e.output,
          event_time: e.event_time ?? e.last_update,
        }));

        return toolResult(
          JSON.stringify({ meta: data.meta, events }, null, 2),
        );
      } catch (error) {
        return toolResult(`Error listing events: ${error}`, true);
      }
    },
  );

  // ── List Acknowledgements ─────────────────────────────────────────────
  server.tool(
    "list_acknowledgements",
    "List active acknowledgements in Centreon — who acknowledged what and when.",
    {
      page: z.number().optional().default(1).describe("Page number"),
      limit: z
        .number()
        .optional()
        .default(50)
        .describe("Results per page"),
      host_name: z
        .string()
        .optional()
        .describe("Filter acknowledgements for a specific host name"),
    },
    async ({ page, limit, host_name }) => {
      const params: Record<string, string> = {
        page: String(page),
        limit: String(limit),
      };

      if (host_name) {
        params["search[host.name]"] = host_name;
      }

      try {
        const data = (await client.get(
          "monitoring/acknowledgements",
          params,
        )) as {
          result?: Array<{
            id?: number;
            host_id?: number;
            host_name?: string;
            service_id?: number | null;
            service_display_name?: string | null;
            entry_time?: string;
            author_name?: string;
            comment?: string;
            is_sticky?: boolean;
            is_persistent_comment?: boolean;
            is_notify_contacts?: boolean;
            state?: number;
            [key: string]: unknown;
          }>;
          meta?: { page: number; limit: number; total: number };
        };

        const acks = (data.result ?? []).map((a) => ({
          id: a.id,
          host_id: a.host_id,
          host_name: a.host_name,
          service_id: a.service_id,
          service_display_name: a.service_display_name,
          type: a.service_id ? "service" : "host",
          state: mapState(
            a.service_id ? "service" : "host",
            a.state ?? -1,
          ),
          state_code: a.state,
          entry_time: a.entry_time,
          author: a.author_name,
          comment: a.comment,
          is_sticky: a.is_sticky,
          is_persistent_comment: a.is_persistent_comment,
          is_notify_contacts: a.is_notify_contacts,
        }));

        return toolResult(
          JSON.stringify(
            { meta: data.meta, acknowledgements: acks },
            null,
            2,
          ),
        );
      } catch (error) {
        return toolResult(
          `Error listing acknowledgements: ${error}`,
          true,
        );
      }
    },
  );

  // ── List Downtimes ────────────────────────────────────────────────────
  server.tool(
    "list_downtimes",
    "List active and scheduled downtimes in Centreon.",
    {
      page: z.number().optional().default(1).describe("Page number"),
      limit: z
        .number()
        .optional()
        .default(50)
        .describe("Results per page"),
      host_name: z
        .string()
        .optional()
        .describe("Filter downtimes for a specific host name"),
      is_active: z
        .boolean()
        .optional()
        .describe(
          "Filter by active status: true for currently active downtimes, false for scheduled",
        ),
    },
    async ({ page, limit, host_name, is_active }) => {
      const params: Record<string, string> = {
        page: String(page),
        limit: String(limit),
      };

      if (host_name) {
        params["search[host.name]"] = host_name;
      }
      if (is_active !== undefined) {
        params["search[is_active]"] = is_active ? "1" : "0";
      }

      try {
        const data = (await client.get("monitoring/downtimes", params)) as {
          result?: Array<{
            id?: number;
            host_id?: number;
            host_name?: string;
            service_id?: number | null;
            service_display_name?: string | null;
            start_time?: string;
            end_time?: string;
            actual_start_time?: string | null;
            author_name?: string;
            comment?: string;
            is_fixed?: boolean;
            is_active?: boolean;
            duration?: number | null;
            [key: string]: unknown;
          }>;
          meta?: { page: number; limit: number; total: number };
        };

        const downtimes = (data.result ?? []).map((d) => ({
          id: d.id,
          host_id: d.host_id,
          host_name: d.host_name,
          service_id: d.service_id,
          service_display_name: d.service_display_name,
          type: d.service_id ? "service" : "host",
          start_time: d.start_time,
          end_time: d.end_time,
          actual_start_time: d.actual_start_time,
          author: d.author_name,
          comment: d.comment,
          is_fixed: d.is_fixed,
          is_active: d.is_active,
          duration: d.duration,
        }));

        return toolResult(
          JSON.stringify({ meta: data.meta, downtimes }, null, 2),
        );
      } catch (error) {
        return toolResult(`Error listing downtimes: ${error}`, true);
      }
    },
  );
}
