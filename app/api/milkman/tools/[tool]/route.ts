import { NextResponse, type NextRequest } from "next/server";
import { milkmanServerConfig } from "@/lib/milkman/config";
import { createSupabaseRepo } from "@/lib/milkman/repo";
import { TOOL_NAMES, runTool, sanitizeArgs } from "@/lib/milkman/tools";
import { verifyToolToken } from "@/lib/milkman/toolauth";
import { createSupabaseServerClient } from "@/lib/supabase/server";

// Read-only data endpoint for the Milkman agent. The agent forwards the signed
// pass the token route put in its dispatch metadata; the pass proves a
// signed-in user started the session and carries their linked player id.
// No database key is involved: reads go through the anon client and RLS.
export async function POST(request: NextRequest, { params }: { params: Promise<{ tool: string }> }) {
  const cfg = milkmanServerConfig();
  if (!cfg) return NextResponse.json({ ok: false, error: "The Milkman is not enabled." }, { status: 404 });

  const auth = request.headers.get("authorization") ?? "";
  const claims = verifyToolToken(auth.startsWith("Bearer ") ? auth.slice(7) : null, cfg.toolsSecret);
  if (!claims) return NextResponse.json({ ok: false, error: "Unauthorized." }, { status: 401 });

  const { tool } = await params;
  if (!(TOOL_NAMES as readonly string[]).includes(tool)) {
    return NextResponse.json({ ok: false, error: "Unknown tool." }, { status: 404 });
  }

  const args = sanitizeArgs(await request.json().catch(() => ({})));
  try {
    const repo = createSupabaseRepo(await createSupabaseServerClient());
    const result = await runTool(tool, args, { playerId: claims.pid }, repo);
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("[milkman] tool failed", tool, e);
    return NextResponse.json({ ok: false, error: "I couldn't look that up right now." }, { status: 500 });
  }
}
