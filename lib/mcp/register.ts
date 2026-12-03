import type { McpServer } from "@modelcontextprotocol/server";
import { TOOL_DESCRIPTIONS, TOOL_SCHEMAS, runMcpTool, type McpToolName, type ScoringBackend } from "./tools";

const READ_ONLY: McpToolName[] = ["list_games", "select_game", "get_game_state"];

// Registers every scorekeeping tool on an MCP server. Each result is the same
// JSON ToolResult the voice agent gets: { ok, say } | { ok:false, ask } | { ok:false, error }.
export function registerScoringTools(server: McpServer, backend: ScoringBackend) {
  for (const name of Object.keys(TOOL_SCHEMAS) as McpToolName[]) {
    server.registerTool(
      name,
      {
        description: TOOL_DESCRIPTIONS[name],
        inputSchema: TOOL_SCHEMAS[name],
        annotations: { readOnlyHint: READ_ONLY.includes(name), destructiveHint: name === "undo_last_event" },
      },
      async (args: Record<string, unknown>) => {
        try {
          const result = await runMcpTool(name, args, backend);
          return {
            content: [{ type: "text" as const, text: JSON.stringify(result) }],
            isError: !result.ok && "error" in result,
          };
        } catch (e) {
          console.error("[mcp]", name, e);
          return {
            content: [{ type: "text" as const, text: JSON.stringify({ ok: false, error: "Server error." }) }],
            isError: true,
          };
        }
      },
    );
  }
}
