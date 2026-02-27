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

function mapHostState(state: number): string {
  return HOST_STATES[state] ?? `Unknown(${state})`;
}

function toolResult(text: string, isError = false) {
  return { content: [{ type: "text" as const, text }], isError };
}

interface RawHost {
  id?: number;
  name?: string;
  alias?: string;
  address?: string;
  state?: number;
  output?: string;
  last_check?: string | null;
  last_state_change?: string | null;
  acknowledged?: boolean;
  in_downtime?: boolean;
  host_groups?: Array<{ id: number; name: string }>;
  [key: string]: unknown;
}

function formatHost(h: RawHost): Record<string, unknown> {
  return {
    id: h.id,
    name: h.name,
    alias: h.alias,
    address: h.address,
    state: mapHostState(h.state ?? -1),
    state_code: h.state,
    output: h.output,
    last_check: h.last_check,
    last_state_change: h.last_state_change,
    acknowledged: h.acknowledged,
    in_downtime: h.in_downtime,
    host_groups: h.host_groups,
  };
}

export function registerHostTools(
  server: McpServer,
  client: CentreonClient,
): void {
  // ── List Hosts ────────────────────────────────────────────────────────
  server.tool(
    "list_hosts",
    "List monitored hosts in Centreon. Filter by name, state, or page through results.",
    {
      page: z
        .number()
        .optional()
        .default(1)
        .describe("Page number for pagination (default: 1)"),
      limit: z
        .number()
        .optional()
        .default(50)
        .describe("Number of results per page (default: 50, max: 100)"),
      search: z
        .string()
        .optional()
        .describe(
          "Search by host name (partial match). Example: 'web' matches 'webserver01'",
        ),
      states: z
        .array(z.enum(["up", "down", "unreachable", "pending"]))
        .optional()
        .describe(
          "Filter by host states. Options: up, down, unreachable, pending",
        ),
    },
    async ({ page, limit, search, states }) => {
      const params: Record<string, string> = {
        page: String(page),
        limit: String(limit),
      };

      if (search) {
        params["search[host.name]"] = search;
      }

      if (states && states.length > 0) {
        params["states"] = states.join(",");
      }

      try {
        const data = (await client.get("monitoring/hosts", params)) as {
          result?: RawHost[];
          meta?: { page: number; limit: number; total: number };
        };

        const hosts = (data.result ?? []).map(formatHost);
        const output = {
          meta: data.meta,
          hosts,
        };
        return toolResult(JSON.stringify(output, null, 2));
      } catch (error) {
        return toolResult(`Error listing hosts: ${error}`, true);
      }
    },
  );

  // ── Get Host ──────────────────────────────────────────────────────────
  server.tool(
    "get_host",
    "Get full details for a specific host by its ID.",
    {
      host_id: z.number().describe("Centreon host ID"),
    },
    async ({ host_id }) => {
      try {
        const data = (await client.get(
          `monitoring/hosts/${host_id}`,
        )) as RawHost;

        return toolResult(JSON.stringify(formatHost(data), null, 2));
      } catch (error) {
        return toolResult(`Error fetching host ${host_id}: ${error}`, true);
      }
    },
  );

  // ── List Host Groups ──────────────────────────────────────────────────
  server.tool(
    "list_host_groups",
    "List host groups configured in Centreon with member counts.",
    {
      page: z.number().optional().default(1).describe("Page number"),
      limit: z.number().optional().default(50).describe("Results per page"),
      search: z
        .string()
        .optional()
        .describe("Search by host group name"),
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
          "configuration/hosts/groups",
          params,
        )) as {
          result?: Array<{
            id?: number;
            name?: string;
            alias?: string;
            members?: unknown[];
            [key: string]: unknown;
          }>;
          meta?: { page: number; limit: number; total: number };
        };

        const groups = (data.result ?? []).map((g) => ({
          id: g.id,
          name: g.name,
          alias: g.alias,
          members_count: Array.isArray(g.members) ? g.members.length : 0,
        }));

        return toolResult(
          JSON.stringify({ meta: data.meta, host_groups: groups }, null, 2),
        );
      } catch (error) {
        return toolResult(`Error listing host groups: ${error}`, true);
      }
    },
  );

  // ── Acknowledge Host ──────────────────────────────────────────────────
  server.tool(
    "acknowledge_host",
    "Acknowledge a host problem in Centreon to suppress notifications.",
    {
      host_id: z.number().describe("Centreon host ID to acknowledge"),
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
          "Keep acknowledgement until host recovers (sticky), not just until next state change",
        ),
    },
    async ({
      host_id,
      comment,
      is_notify_contacts,
      is_persistent_comment,
      is_sticky,
    }) => {
      try {
        await client.post(
          `monitoring/hosts/${host_id}/acknowledgements`,
          {
            comment,
            is_notify_contacts,
            is_persistent_comment,
            is_sticky,
          },
        );

        return toolResult(
          `Host ${host_id} acknowledged successfully.\nComment: ${comment}`,
        );
      } catch (error) {
        return toolResult(
          `Error acknowledging host ${host_id}: ${error}`,
          true,
        );
      }
    },
  );

  // ── Add Host Downtime ─────────────────────────────────────────────────
  server.tool(
    "add_downtime_host",
    "Schedule a downtime for a host in Centreon to suppress notifications during maintenance.",
    {
      host_id: z.number().describe("Centreon host ID"),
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
          "Fixed downtime starts immediately; flexible downtime starts at first problem within the window",
        ),
      duration: z
        .number()
        .optional()
        .describe(
          "Duration in seconds for flexible downtimes (only used when is_fixed=false)",
        ),
    },
    async ({ host_id, start_time, end_time, comment, is_fixed, duration }) => {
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
          `monitoring/hosts/${host_id}/downtimes`,
          body,
        );

        return toolResult(
          `Downtime scheduled for host ${host_id}.\nStart: ${start_time}\nEnd: ${end_time}\nComment: ${comment}`,
        );
      } catch (error) {
        return toolResult(
          `Error adding downtime for host ${host_id}: ${error}`,
          true,
        );
      }
    },
  );
}
