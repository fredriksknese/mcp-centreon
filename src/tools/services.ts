import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { CentreonClient } from "../centreon-client.js";

// Service states: 0=Ok, 1=Warning, 2=Critical, 3=Unknown, 4=Pending
const SERVICE_STATES: Record<number, string> = {
  0: "Ok",
  1: "Warning",
  2: "Critical",
  3: "Unknown",
  4: "Pending",
};

function mapServiceState(state: number): string {
  return SERVICE_STATES[state] ?? `Unknown(${state})`;
}

function toolResult(text: string, isError = false) {
  return { content: [{ type: "text" as const, text }], isError };
}

interface RawService {
  id?: number;
  display_name?: string;
  description?: string;
  host_id?: number;
  host_name?: string;
  state?: number;
  output?: string;
  last_check?: string | null;
  last_state_change?: string | null;
  acknowledged?: boolean;
  in_downtime?: boolean;
  service_groups?: Array<{ id: number; name: string }>;
  [key: string]: unknown;
}

function formatService(s: RawService): Record<string, unknown> {
  return {
    id: s.id,
    display_name: s.display_name ?? s.description,
    host_id: s.host_id,
    host_name: s.host_name,
    state: mapServiceState(s.state ?? -1),
    state_code: s.state,
    output: s.output,
    last_check: s.last_check,
    last_state_change: s.last_state_change,
    acknowledged: s.acknowledged,
    in_downtime: s.in_downtime,
    service_groups: s.service_groups,
  };
}

export function registerServiceTools(
  server: McpServer,
  client: CentreonClient,
): void {
  // ── List Services ─────────────────────────────────────────────────────
  server.tool(
    "list_services",
    "List monitored services in Centreon. Filter by host, state, or service name.",
    {
      page: z.number().optional().default(1).describe("Page number"),
      limit: z
        .number()
        .optional()
        .default(50)
        .describe("Results per page (default: 50, max: 100)"),
      host_name: z
        .string()
        .optional()
        .describe("Filter services belonging to a specific host name"),
      search: z
        .string()
        .optional()
        .describe("Search by service display name (partial match)"),
      states: z
        .array(
          z.enum(["ok", "warning", "critical", "unknown", "pending"]),
        )
        .optional()
        .describe(
          "Filter by service states. Options: ok, warning, critical, unknown, pending",
        ),
    },
    async ({ page, limit, host_name, search, states }) => {
      const params: Record<string, string> = {
        page: String(page),
        limit: String(limit),
      };

      if (host_name) {
        params["search[host.name]"] = host_name;
      }

      if (search) {
        params["search[service.display_name]"] = search;
      }

      if (states && states.length > 0) {
        params["states"] = states.join(",");
      }

      try {
        const data = (await client.get(
          "monitoring/services",
          params,
        )) as {
          result?: RawService[];
          meta?: { page: number; limit: number; total: number };
        };

        const services = (data.result ?? []).map(formatService);
        return toolResult(
          JSON.stringify({ meta: data.meta, services }, null, 2),
        );
      } catch (error) {
        return toolResult(`Error listing services: ${error}`, true);
      }
    },
  );

  // ── Get Service ───────────────────────────────────────────────────────
  server.tool(
    "get_service",
    "Get full details for a specific service by host ID and service ID.",
    {
      host_id: z.number().describe("Centreon host ID"),
      service_id: z.number().describe("Centreon service ID"),
    },
    async ({ host_id, service_id }) => {
      try {
        const data = (await client.get(
          `monitoring/hosts/${host_id}/services/${service_id}`,
        )) as RawService;

        return toolResult(JSON.stringify(formatService(data), null, 2));
      } catch (error) {
        return toolResult(
          `Error fetching service ${service_id} on host ${host_id}: ${error}`,
          true,
        );
      }
    },
  );

  // ── List Service Groups ───────────────────────────────────────────────
  server.tool(
    "list_service_groups",
    "List service groups configured in Centreon.",
    {
      page: z.number().optional().default(1).describe("Page number"),
      limit: z.number().optional().default(50).describe("Results per page"),
      search: z
        .string()
        .optional()
        .describe("Search by service group name"),
    },
    async ({ page, limit, search }) => {
      const params: Record<string, string> = {
        page: String(page),
        limit: String(limit),
      };

      if (search) {
        params["search[name]"] = search;
      }

      try {
        const data = (await client.get(
          "configuration/services/groups",
          params,
        )) as {
          result?: Array<{
            id?: number;
            name?: string;
            alias?: string;
            [key: string]: unknown;
          }>;
          meta?: { page: number; limit: number; total: number };
        };

        return toolResult(
          JSON.stringify(
            {
              meta: data.meta,
              service_groups: data.result ?? [],
            },
            null,
            2,
          ),
        );
      } catch (error) {
        return toolResult(`Error listing service groups: ${error}`, true);
      }
    },
  );

  // ── Acknowledge Service ───────────────────────────────────────────────
  server.tool(
    "acknowledge_service",
    "Acknowledge a service problem in Centreon to suppress notifications.",
    {
      host_id: z.number().describe("Centreon host ID"),
      service_id: z.number().describe("Centreon service ID to acknowledge"),
      comment: z
        .string()
        .describe("Comment explaining the acknowledgement"),
      is_notify_contacts: z
        .boolean()
        .optional()
        .default(false)
        .describe("Notify contacts about this acknowledgement"),
      is_persistent_comment: z
        .boolean()
        .optional()
        .default(true)
        .describe("Keep comment after the problem is resolved"),
      is_sticky: z
        .boolean()
        .optional()
        .default(true)
        .describe(
          "Keep acknowledgement until service recovers (sticky)",
        ),
    },
    async ({
      host_id,
      service_id,
      comment,
      is_notify_contacts,
      is_persistent_comment,
      is_sticky,
    }) => {
      try {
        await client.post(
          `monitoring/hosts/${host_id}/services/${service_id}/acknowledgements`,
          {
            comment,
            is_notify_contacts,
            is_persistent_comment,
            is_sticky,
          },
        );

        return toolResult(
          `Service ${service_id} on host ${host_id} acknowledged successfully.\nComment: ${comment}`,
        );
      } catch (error) {
        return toolResult(
          `Error acknowledging service ${service_id} on host ${host_id}: ${error}`,
          true,
        );
      }
    },
  );

  // ── Add Service Downtime ──────────────────────────────────────────────
  server.tool(
    "add_downtime_service",
    "Schedule a downtime for a service in Centreon to suppress notifications during maintenance.",
    {
      host_id: z.number().describe("Centreon host ID"),
      service_id: z.number().describe("Centreon service ID"),
      start_time: z
        .string()
        .describe(
          "Downtime start time in ISO 8601 format (e.g., 2024-01-15T10:00:00Z)",
        ),
      end_time: z
        .string()
        .describe(
          "Downtime end time in ISO 8601 format (e.g., 2024-01-15T12:00:00Z)",
        ),
      comment: z.string().describe("Reason for the downtime"),
      is_fixed: z
        .boolean()
        .optional()
        .default(true)
        .describe(
          "Fixed downtime starts immediately; flexible starts at first problem within window",
        ),
      duration: z
        .number()
        .optional()
        .describe(
          "Duration in seconds for flexible downtimes (only used when is_fixed=false)",
        ),
    },
    async ({
      host_id,
      service_id,
      start_time,
      end_time,
      comment,
      is_fixed,
      duration,
    }) => {
      const body: Record<string, unknown> = {
        start_time,
        end_time,
        comment,
        is_fixed,
      };

      if (!is_fixed && duration !== undefined) {
        body.duration = duration;
      }

      try {
        await client.post(
          `monitoring/hosts/${host_id}/services/${service_id}/downtimes`,
          body,
        );

        return toolResult(
          `Downtime scheduled for service ${service_id} on host ${host_id}.\nStart: ${start_time}\nEnd: ${end_time}\nComment: ${comment}`,
        );
      } catch (error) {
        return toolResult(
          `Error adding downtime for service ${service_id} on host ${host_id}: ${error}`,
          true,
        );
      }
    },
  );
}
