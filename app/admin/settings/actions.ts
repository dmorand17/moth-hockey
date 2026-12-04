"use server";

import { revalidatePath } from "next/cache";
import { getAuthSession } from "@/lib/auth";
import { ok, fail, type ActionResult } from "@/lib/action-result";
import { parseSaveInput, type SaveInput } from "@/lib/milkman/settings";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { milkmanServerConfig } from "@/lib/milkman/config";
import { envDefaults, isValidId } from "@/lib/milkman/models";
import { checkLlm, checkTts, inferenceToken, type CheckResult } from "@/lib/milkman/inference-check";

export async function saveMilkmanModels(input: SaveInput): Promise<ActionResult> {
  const session = await getAuthSession();
  if (!session) return fail("Not signed in.");
  if (session.role !== "admin") return fail("Admins only.");

  const parsed = parseSaveInput(input);
  if (!parsed.ok) return fail(parsed.error);

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("milkman_settings").upsert({
    id: 1,
    ...parsed.row,
    updated_at: new Date().toISOString(),
    updated_by: session.userId,
  });
  if (error) return fail(error.message);
  revalidatePath("/admin/settings");
  return ok("Saved. The next Milkman session will use these models.");
}

export async function resetMilkmanModels(): Promise<ActionResult> {
  const session = await getAuthSession();
  if (!session) return fail("Not signed in.");
  if (session.role !== "admin") return fail("Admins only.");

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("milkman_settings").delete().eq("id", 1);
  if (error) return fail(error.message);
  revalidatePath("/admin/settings");
  return ok("Reset to env defaults. The next Milkman session will use them.");
}

export type ModelTest = { llm?: CheckResult; tts?: CheckResult };

/**
 * One real request per model with what's typed (blank = the default): the LLM must
 * answer, and the TTS model and voice must speak a line the page then plays.
 */
export async function testMilkmanModels(input: { llm?: string; tts?: string; ttsVoice?: string }): Promise<ModelTest | { error: string }> {
  const session = await getAuthSession();
  if (!session || session.role !== "admin") return { error: "Admins only." };
  const cfg = milkmanServerConfig();
  if (!cfg) return { error: "The Milkman isn't configured on this server, so there's nothing to test against." };

  const defaults = envDefaults();
  const pick = (slot: "llm" | "tts" | "ttsVoice") => input[slot]?.trim() || defaults[slot];
  const out: ModelTest = {};
  const jwt = await inferenceToken(cfg.apiKey, cfg.apiSecret);

  if (input.llm !== undefined) {
    const llm = pick("llm");
    out.llm = isValidId("llm", llm) ? await checkLlm(jwt, llm) : { ok: false, error: "That isn't shaped like provider/model." };
  }
  if (input.tts !== undefined || input.ttsVoice !== undefined) {
    const tts = pick("tts");
    const voice = pick("ttsVoice");
    out.tts =
      isValidId("tts", tts) && isValidId("ttsVoice", voice)
        ? await checkTts(jwt, tts, voice, "Hey, Virtual Milkman here. What can I do for you?")
        : { ok: false, error: "Check the model (provider/model) and the voice (id or name alone)." };
  }
  return out;
}
