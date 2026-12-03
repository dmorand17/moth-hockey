import { createMcpHandler } from "mcp-handler";
import { bearerMatches, mcpConfig } from "@/lib/mcp/auth";
import { createServiceBackend } from "@/lib/mcp/backend";
import { registerScoringTools } from "@/lib/mcp/register";

// Remote MCP server for live scorekeeping (Streamable HTTP, stateless).
// Off unless MCP_ENABLED=1 and MCP_API_TOKEN is set. Every request must carry
// `Authorization: Bearer $MCP_API_TOKEN`; the service-role backend is only
// built after that check.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const mcp = createMcpHandler((server) => registerScoringTools(server, createServiceBackend()), {
  serverInfo: { name: "moth-scorekeeper", version: "0.1.0" },
});

async function handle(request: Request): Promise<Response> {
  const cfg = mcpConfig();
  if (!cfg) return new Response("Not found", { status: 404 });
  if (!bearerMatches(request.headers.get("authorization"), cfg.token)) {
    return Response.json(
      { error: "unauthorized" },
      { status: 401, headers: { "WWW-Authenticate": 'Bearer realm="moth-scorekeeper"' } },
    );
  }
  return mcp(request);
}

export { handle as GET, handle as POST, handle as DELETE };
