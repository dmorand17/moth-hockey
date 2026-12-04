import { requireRole } from "@/lib/auth";
import { envDefaults, resolveModels } from "@/lib/milkman/models";
import { loadSavedSettings } from "@/lib/milkman/settings";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ModelSettings } from "./ModelSettings";

export const dynamic = "force-dynamic";

export default async function AdminSettingsPage() {
  await requireRole(["admin"]);
  const defaults = envDefaults();
  const saved = await loadSavedSettings(await createSupabaseServerClient());
  const effective = resolveModels(saved, defaults);

  return (
    <div className="max-w-xl space-y-4">
      <header>
        <h2 className="font-display text-2xl tracking-[0.06em] text-ink">MILKMAN MODELS</h2>
        <p className="text-[14px] text-ink-dim mt-2 leading-relaxed">
          Pick the speech-to-text, language, and voice models the Milkman uses. Built to sit
          next to the <a href="/admin/costs" className="text-ice hover:text-ink">cost tracker</a>;
          a session started after you save uses the new models, with no agent redeploy.
        </p>
      </header>
      <ModelSettings saved={saved} effective={effective} defaults={defaults} />
    </div>
  );
}
