"use server";

import { revalidatePath } from "next/cache";
import { getAuthSession } from "@/lib/auth";
import { ok, fail, type ActionResult } from "@/lib/action-result";
import { parseSaveInput, type SaveInput } from "@/lib/milkman/settings";
import { createSupabaseServerClient } from "@/lib/supabase/server";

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
  revalidatePath("/admin/ai");
  return ok("Saved. The next Milkman session will use these models.");
}

export async function resetMilkmanModels(): Promise<ActionResult> {
  const session = await getAuthSession();
  if (!session) return fail("Not signed in.");
  if (session.role !== "admin") return fail("Admins only.");

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("milkman_settings").delete().eq("id", 1);
  if (error) return fail(error.message);
  revalidatePath("/admin/ai");
  return ok("Reset to env defaults. The next Milkman session will use them.");
}
