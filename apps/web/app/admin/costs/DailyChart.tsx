import { formatUsd } from "@/lib/usage/cost";
import type { DayPoint } from "@/lib/usage/stats";

// Dependency-free SVG bar chart (the repo has no chart library). Server component.
export function DailyChart({ points }: { points: DayPoint[] }) {
  const W = 720;
  const H = 160;
  const pad = { l: 8, r: 8, t: 8, b: 22 };
  const max = Math.max(...points.map((p) => p.costUsd), 0.0001);
  const bw = (W - pad.l - pad.r) / points.length;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Daily estimated cost, last 30 days (Eastern time)" className="w-full h-auto">
      {points.map((p, i) => {
        const h = (p.costUsd / max) * (H - pad.t - pad.b);
        const x = pad.l + i * bw;
        return (
          <g key={p.date}>
            <title>{`${p.date}: ${formatUsd(p.costUsd)}`}</title>
            <rect x={x + 1} y={H - pad.b - h} width={Math.max(bw - 2, 1)} height={Math.max(h, p.costUsd > 0 ? 1 : 0)} className="fill-ice" />
            {(i % 5 === 0 || i === points.length - 1) && (
              <text x={x + bw / 2} y={H - 6} textAnchor="middle" className="fill-ink-faint" fontSize="9">
                {p.date.slice(5)}
              </text>
            )}
          </g>
        );
      })}
      <text x={W - pad.r} y={pad.t + 8} textAnchor="end" className="fill-ink-dim" fontSize="10">
        {`max ${formatUsd(max)}`}
      </text>
    </svg>
  );
}
