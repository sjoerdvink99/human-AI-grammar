// [tool translate] evaluated responses -> evaluation_plot / *_plot
import type { ResponseRecord } from '../types';
import { keyValue } from '../lib/flow';

export function evalKeys(responses: ResponseRecord[]): string[] {
  return [...new Set(responses.flatMap((r) => Object.keys(r.evals)))];
}

interface Group { name: string; values: (number | boolean)[]; invalid: number }

export function groupValues(responses: ResponseRecord[], evalKey: string, groupBy: string): Group[] {
  const map = new Map<string, Group>();
  for (const r of responses) {
    const name = keyValue(r, groupBy);
    const g = map.get(name) ?? { name, values: [], invalid: 0 };
    for (const v of r.evals[evalKey] ?? []) {
      if (v === null || v === undefined) g.invalid++;
      else g.values.push(v);
    }
    map.set(name, g);
  }
  return [...map.values()];
}

const quantile = (s: number[], q: number) => {
  const p = (s.length - 1) * q, lo = Math.floor(p), hi = Math.ceil(p);
  return s[lo] + (s[hi] - s[lo]) * (p - lo);
};
const fmt = (x: number) => (Math.abs(x) >= 100 ? x.toFixed(0) : Number(x.toFixed(2)).toString());
const trunc = (s: string, n = 22) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

export function Plot({ responses, evalKey, groupBy, width = 380, title, domain }: {
  responses: ResponseRecord[]; evalKey: string; groupBy: string; width?: number; title?: string; domain?: [number, number];
}) {
  const groups = groupValues(responses, evalKey, groupBy);
  if (!groups.length || !evalKey) return <div className="muted small">No scores to plot yet.</div>;
  const all = groups.flatMap((g) => g.values);
  const boolean = all.length > 0 && all.every((v) => typeof v === 'boolean');
  const labelW = 120, rowH = boolean ? 26 : 30, padTop = title ? 22 : 6, axisH = 22;
  const plotW = width - labelW - 16;
  const height = padTop + groups.length * rowH + axisH;
  let lo = 0, hi = 1;
  if (!boolean) {
    const nums = all as number[];
    lo = domain ? domain[0] : Math.min(...nums, 0);
    hi = domain ? domain[1] : Math.max(...nums, 1);
    if (hi === lo) hi = lo + 1;
  }
  const x = (v: number) => labelW + ((v - lo) / (hi - lo)) * plotW;
  const ticks = boolean ? [0, 0.25, 0.5, 0.75, 1] : Array.from({ length: 5 }, (_, i) => lo + ((hi - lo) * i) / 4);

  return (
    <svg width={width} height={height} className="plot" role="img" aria-label={`${evalKey} by ${groupBy}`}>
      {title && <text x={4} y={14} className="plot-title">{title}</text>}
      {ticks.map((t) => (
        <g key={t}>
          <line x1={x(t)} x2={x(t)} y1={padTop} y2={height - axisH} className="grid" />
          <text x={x(t)} y={height - 8} textAnchor="middle" className="tick">{boolean ? `${t * 100}%` : fmt(t)}</text>
        </g>
      ))}
      {groups.map((g, i) => {
        const y = padTop + i * rowH;
        const cy = y + rowH / 2;
        let body;
        if (boolean) {
          const n = g.values.length;
          const p = n ? g.values.filter(Boolean).length / n : 0;
          body = (
            <g>
              <rect x={labelW} y={y + 4} width={plotW} height={rowH - 8} className="bar-bg" />
              <rect x={labelW} y={y + 4} width={p * plotW} height={rowH - 8} className="bar" />
              <text x={labelW + 4} y={cy + 4} className="bar-label">{`${(p * 100).toFixed(0)}% true (n=${n}${g.invalid ? `, ${g.invalid} invalid` : ''})`}</text>
            </g>
          );
        } else {
          const s = (g.values as number[]).slice().sort((a, b) => a - b);
          if (!s.length) body = <text x={labelW + 4} y={cy + 4} className="tick">no valid values ({g.invalid} invalid)</text>;
          else {
            const [q1, med, q3] = [quantile(s, 0.25), quantile(s, 0.5), quantile(s, 0.75)];
            const mean = s.reduce((a, b) => a + b, 0) / s.length;
            body = (
              <g>
                <line x1={x(s[0])} x2={x(s[s.length - 1])} y1={cy} y2={cy} className="whisker" />
                <rect x={x(q1)} y={y + 6} width={Math.max(1, x(q3) - x(q1))} height={rowH - 12} className="box" />
                <line x1={x(med)} x2={x(med)} y1={y + 6} y2={y + rowH - 6} className="median" />
                {s.map((v, k) => <circle key={k} cx={x(v)} cy={cy + (((k * 7) % 9) - 4)} r={2.2} className="dot" />)}
                <title>{`${g.name}: mean ${fmt(mean)}, median ${fmt(med)}, n=${s.length}${g.invalid ? `, ${g.invalid} invalid` : ''}`}</title>
              </g>
            );
          }
        }
        return (
          <g key={g.name}>
            <text x={labelW - 6} y={cy + 4} textAnchor="end" className="group-label"><title>{g.name}</title>{trunc(g.name)}</text>
            {body}
          </g>
        );
      })}
    </svg>
  );
}

/** Shared numeric domain so current and baseline plots are comparable. */
export function sharedDomain(sets: ResponseRecord[][], evalKey: string): [number, number] | undefined {
  const nums = sets.flatMap((rs) => rs.flatMap((r) => (r.evals[evalKey] ?? []).filter((v): v is number => typeof v === 'number')));
  if (!nums.length) return undefined;
  return [Math.min(0, ...nums), Math.max(1, ...nums)];
}
