import { ActionForm } from "@/components/ActionForm";
import { SubmitButton } from "@/components/SubmitButton";
import { METRICS } from "@/lib/usage/cost";
import { deletePrice, savePrice } from "./actions";

export type PriceRowView = { id: string; model: string; unit: string; usd_per_unit: number; effective_from: string; note: string | null };

/** Human-friendly rate: tokens/chars per 1M, seconds per minute. */
function friendly(unit: string, perUnit: number): string {
  if (unit.includes("tokens") || unit === "tts_characters") return `$${+(perUnit * 1e6).toPrecision(6)} / 1M`;
  if (unit.endsWith("_seconds")) return `$${+(perUnit * 60).toPrecision(6)} / min`;
  return `$${+perUnit.toPrecision(6)} / min`;
}

const inputCls = "min-h-9 rounded border border-rule bg-board-2 px-2 text-[13px] text-ink";

export function PriceEditor({ prices }: { prices: PriceRowView[] }) {
  return (
    <div className="space-y-3">
      <div className="panel overflow-x-auto">
        <table className="board-table">
          <thead>
            <tr>
              <th className="text-left pl-5">Model</th>
              <th className="text-left">Unit</th>
              <th className="text-right">USD / unit</th>
              <th className="text-right">Rate</th>
              <th className="text-left">Effective</th>
              <th className="text-left">Note</th>
              <th className="pr-5" />
            </tr>
          </thead>
          <tbody>
            {prices.map((p) => (
              <tr key={p.id}>
                <td className="pl-5 font-mono text-[12px] text-ink">{p.model}</td>
                <td className="font-mono text-[12px] text-ink-dim">{p.unit}</td>
                <td className="text-right font-mono text-[12px]">{p.usd_per_unit}</td>
                <td className="text-right text-[12px]">{friendly(p.unit, p.usd_per_unit)}</td>
                <td className="text-[12px]">{p.effective_from}</td>
                <td className="text-[12px] text-ink-dim">{p.note}</td>
                <td className="pr-5 text-right">
                  <ActionForm action={deletePrice} successToast="Price deleted">
                    <input type="hidden" name="id" value={p.id} />
                    <SubmitButton className="text-[12px] text-ink-faint hover:text-goal" pendingLabel="…">
                      Delete
                    </SubmitButton>
                  </ActionForm>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ActionForm action={savePrice} className="panel-bare p-4 flex flex-wrap items-end gap-3">
        <label className="text-[12px] text-ink-dim grid gap-1">
          Model
          <input name="model" required placeholder="deepgram/nova-3" className={inputCls} />
        </label>
        <label className="text-[12px] text-ink-dim grid gap-1">
          Unit
          <select name="unit" className={inputCls} defaultValue="llm_input_tokens">
            {METRICS.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </label>
        <label className="text-[12px] text-ink-dim grid gap-1">
          USD per unit
          <input name="usd_per_unit" required inputMode="decimal" placeholder="0.0000004" className={inputCls} />
        </label>
        <label className="text-[12px] text-ink-dim grid gap-1">
          Effective from
          <input name="effective_from" type="date" required className={inputCls} />
        </label>
        <label className="text-[12px] text-ink-dim grid gap-1">
          Note
          <input name="note" className={inputCls} />
        </label>
        <SubmitButton className="min-h-9 px-4 rounded bg-ice text-board font-semibold text-[13px]" pendingLabel="Saving…">
          Add / update price
        </SubmitButton>
      </ActionForm>
      <p className="text-ink-faint text-[11px]">
        Per-unit prices: tokens and characters are per single token/character (divide the per-1M rate by 1,000,000), audio
        seconds are per second (divide the per-minute rate by 60). Saving the same model, unit and date updates that row.
        Changes only affect usage recorded afterwards; stored estimates are not rewritten.
      </p>
    </div>
  );
}
