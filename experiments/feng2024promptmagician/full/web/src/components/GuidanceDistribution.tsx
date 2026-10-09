import * as d3 from "d3";
import type { BrowserItem, GenerationSettings } from "../../../shared/types";

/**
 * guidance_scale_distribution_1: guidance scales of the selected images on one axis,
 * next to the current guidance range, which the user can adopt ([human modify]).
 */
export function GuidanceDistribution({ items, settings, setSettings }: {
  items: BrowserItem[]; settings: GenerationSettings; setSettings: (s: GenerationSettings) => void;
}) {
  if (!items.length) return null;
  const W = 340, H = 74, M = 14;
  const x = d3.scaleLinear([0, 20], [M, W - M]);
  const gs = items.map((i) => i.guidanceScale);
  // simple dot stacking
  const stacks = new Map<number, number>();
  const dots = items.map((i) => {
    const b = Math.round(i.guidanceScale * 2) / 2;
    const n = stacks.get(b) ?? 0;
    stacks.set(b, n + 1);
    return { i, cx: x(i.guidanceScale), cy: H - 22 - n * 9 };
  });
  const lo = Math.min(...gs), hi = Math.max(...gs);
  return (
    <section className="panel">
      <h2>Guidance scale distribution</h2>
      <svg width={W} height={H} className="gsd">
        <rect x={x(settings.guidanceMin)} width={Math.max(1, x(settings.guidanceMax) - x(settings.guidanceMin))} y={4} height={H - 22} className="range" />
        {x.ticks(10).map((t) => (
          <g key={t} transform={`translate(${x(t)},${H - 14})`}>
            <line y2={4} />
            <text y={13} textAnchor="middle">{t}</text>
          </g>
        ))}
        <line x1={M} x2={W - M} y1={H - 14} y2={H - 14} />
        {dots.map(({ i, cx, cy }) => (
          <circle key={i.id} cx={cx} cy={cy} r={4} className={i.kind}><title>{`${i.id}: ${i.guidanceScale}`}</title></circle>
        ))}
      </svg>
      <div className="muted">
        selected: {lo}–{hi} (mean {(d3.mean(gs) ?? 0).toFixed(1)}) · current range {settings.guidanceMin}–{settings.guidanceMax}{" "}
        <button className="link" onClick={() => setSettings({ ...settings, guidanceMin: lo, guidanceMax: Math.max(hi, lo + 0.5) })}>
          use selected range
        </button>
      </div>
    </section>
  );
}
