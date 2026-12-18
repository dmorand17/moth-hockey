"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ok, fail, type ActionResult } from "@/lib/action-result";
import { METRICS } from "@/lib/usage/cost";

export async function savePrice(formData: FormData): Promise<ActionResult> {
  await requireRole(["admin"]);
  const model = String(formData.get("model") ?? "").trim();
  const unit = String(formData.get("unit") ?? "");
  const price = Number(String(formData.get("usd_per_unit") ?? "").trim());
  const effective = String(formData.get("effective_from") ?? "").trim();
  const note = String(formData.get("note") ?? "").trim() || null;

  if (!model || model.length > 200) return fail("Model is required (e.g. deepgram/nova-3).");
  if (!(METRICS as readonly string[]).includes(unit)) return fail("Pick a valid unit.");
  if (!Number.isFinite(price) || price < 0) return fail("Price must be a number ≥ 0.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(effective)) return fail("Effective date must be YYYY-MM-DD.");

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase
    .from("ai_price_table")
    .upsert({ model, unit, usd_per_unit: price, effective_from: effective, note }, { onConflict: "model,unit,effective_from" });
  if (error) return fail(error.message);
  revalidatePath("/admin/costs");
  return ok("Price saved. It applies to usage recorded from now on.");
}

export async function deletePrice(formData: FormData): Promise<ActionResult> {
  await requireRole(["admin"]);
  const id = String(formData.get("id") ?? "");
  if (!id) return fail("Missing price id.");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("ai_price_table").delete().eq("id", id);
  if (error) return fail(error.message);
  revalidatePath("/admin/costs");
  return ok("Price deleted.");
}
