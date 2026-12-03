"use client";

import { useId, useState } from "react";
import { Disclosure } from "@/components/Disclosure";
import { LEAGUE_TIME_ZONE } from "@/lib/timezone";

export type VoiceLogRow = {
  id: number;
  kind: string;
  text: string;
  tool: string | null;
  args: unknown;
  result: unknown;
  created_at: string;
};

const WHO: Record<string, string> = { user: "You", agent: "Agent" };

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-US", {
    timeZone: LEAGUE_TIME_ZONE,
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  });

// "ok · Clock set to 10:02." / "asked · Which Morgan?" / "error · …"
function outcome(result: unknown): string {
  const r = (result ?? {}) as { ok?: boolean; say?: string; ask?: string; error?: string };
  if (r.ask) return `asked · ${r.ask}`;
  if (r.error) return `error · ${r.error}`;
  return r.ok ? `ok${r.say ? ` · ${r.say}` : ""}` : "no result";
}

// A real code font: the app's `font-mono` maps to Inter, its number font.
const CODE_FONT = { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace' };
const PRE = "mt-1 p-2 border border-rule rounded-[2px] bg-board text-[12px] leading-[1.5] text-ink-dim whitespace-pre-wrap break-all";

const hasJson = (v: unknown) => !!v && typeof v === "object" && Object.keys(v).length > 0;

// Inputs and full result, pretty-printed, collapsed until asked for.
// One command: name and outcome on the left, a Details toggle on the same
// line at the right, and the pretty-printed input and result below when open.
function ToolEntry({ tool, args, result }: { tool: string | null; args: unknown; result: unknown }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const hasDetails = hasJson(args) || hasJson(result);
  return (
    <>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <span className="eyebrow text-[10px] mr-1.5">Command</span>
          <code className="text-ink">{tool}</code>
          <span className="block text-ink-dim">{outcome(result)}</span>
        </div>
        {hasDetails && (
          <button
            type="button"
            aria-expanded={open}
            aria-controls={id}
            onClick={() => setOpen((o) => !o)}
            className="shrink-0 flex items-center gap-1 min-h-[32px] px-3 rounded-full border border-ice/40 bg-board-3 text-ice text-[12px] font-semibold hover:border-ice transition-colors"
          >
            Details
            <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`}>
              <path d="M5.23 7.21a.75.75 0 0 1 1.06.02L10 11.17l3.71-3.94a.75.75 0 1 1 1.08 1.04l-4.25 4.5a.75.75 0 0 1-1.08 0l-4.25-4.5a.75.75 0 0 1 .02-1.06Z" />
            </svg>
          </button>
        )}
      </div>
      {hasDetails && (
        <div id={id} hidden={!open}>
          {hasJson(args) && (
            <>
              <div className="eyebrow text-[10px] mt-1">Input</div>
              <pre className={PRE} style={CODE_FONT}>{JSON.stringify(args, null, 2)}</pre>
            </>
          )}
          {hasJson(result) && (
            <>
              <div className="eyebrow text-[10px] mt-1">Result</div>
              <pre className={PRE} style={CODE_FONT}>{JSON.stringify(result, null, 2)}</pre>
            </>
          )}
        </div>
      )}
    </>
  );
}

// Admin-only record of every voice-scorekeeper interaction in a game, newest
// first: what was said, what the agent replied, and each command with its result.
export function VoiceLog({ rows }: { rows: VoiceLogRow[] }) {
  return (
    <Disclosure label={`Voice log (${rows.length})`}>
      {rows.length === 0 ? (
        <p>No voice scorekeeping in this game.</p>
      ) : (
        <ol className="panel divide-y divide-rule text-[13px] leading-5">
          {rows.map((r) => (
            <li key={r.id} className="px-3 py-2 grid grid-cols-[auto_1fr] gap-x-3">
              <span className="text-ink-faint tabular-nums">{time(r.created_at)}</span>
              <div className="min-w-0">
                {r.kind === "tool" ? (
                  <ToolEntry tool={r.tool} args={r.args} result={r.result} />
                ) : (
                  <>
                    <span className="eyebrow text-[10px] mr-1.5">{WHO[r.kind] ?? r.kind}</span>
                    <span className={r.kind === "user" ? "text-ink-dim" : "text-ink"}>{r.text}</span>
                  </>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
    </Disclosure>
  );
}
