import { NextResponse, type NextRequest } from "next/server";
import { checkIngestAuth } from "@/lib/usage/auth";
import { storeUsage } from "@/lib/usage/store";
import { validateIngestPayload } from "@/lib/usage/validate";

// Usage ingest for LiveKit agents (and any other AI caller). Authenticated by
// the shared secret USAGE_INGEST_TOKEN, not a user session. See docs/COSTS.md.
export const runtime = "nodejs";

const MAX_BODY_BYTES = 64 * 1024;

export async function POST(request: NextRequest) {
  const auth = checkIngestAuth(request.headers.get("authorization"), process.env.USAGE_INGEST_TOKEN);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) return NextResponse.json({ error: "body_too_large" }, { status: 413 });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const parsed = validateIngestPayload(body);
  if (!parsed.ok) return NextResponse.json({ error: "invalid_payload", detail: parsed.error }, { status: 400 });

  const result = await storeUsage(parsed.value);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ ok: true, inserted: result.inserted, unpriced: result.unpriced });
}
