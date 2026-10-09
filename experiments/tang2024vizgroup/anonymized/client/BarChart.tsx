// Small grouped horizontal bar chart used for r15, r31 and r33.
export interface Bar {
  category: string;
  series: string;
  value: number | null;
  color: string;
  highlight?: boolean;
  label?: string;
}

export function BarChart({ bars, max, threshold, format = (v) => String(v), width = 520 }: {
  bars: Bar[];
  max?: number;
  threshold?: number;
  format?: (v: number) => string;
  width?: number;
}) {
  const cats = [...new Set(bars.map((b) => b.category))];
  const series = [...new Set(bars.map((b) => b.series))];
  const barH = 14, gap = 10, labelW = 170, right = 60;
  const rowH = series.length * barH + gap;
  const H = cats.length * rowH + 20;
  const vmax = max ?? Math.max(1e-9, threshold ?? 0, ...bars.map((b) => b.value ?? 0));
  const sx = (v: number) => labelW + (v / vmax) * (width - labelW - right);
  return (
    <svg viewBox={`0 0 ${width} ${H}`} className="barchart" style={{ width: "100%", maxWidth: width }}>
      {cats.map((c, ci) => (
        <g key={c} transform={`translate(0 ${ci * rowH})`}>
          <text x={labelW - 8} y={(series.length * barH) / 2 + 4} textAnchor="end" className="tick">
            {c.length > 26 ? c.slice(0, 25) + "…" : c}
          </text>
          {series.map((s, si) => {
            const b = bars.find((x) => x.category === c && x.series === s);
            if (!b) return null;
            return (
              <g key={s}>
                <rect x={labelW} y={si * barH} width={b.value === null ? 0 : Math.max(1, sx(b.value) - labelW)} height={barH - 2} fill={b.color}
                  stroke={b.highlight ? "#111" : "none"} strokeWidth={b.highlight ? 2 : 0}>
                  <title>{`${c} · ${s}: ${b.value === null ? "n/a" : format(b.value)}${b.label ? ` (${b.label})` : ""}`}</title>
                </rect>
                <text x={(b.value === null ? labelW : sx(b.value)) + 4} y={si * barH + barH - 4} className="tick small">
                  {b.value === null ? "n/a" : format(b.value)}
                </text>
              </g>
            );
          })}
        </g>
      ))}
      {threshold !== undefined && (
        <g>
          <line x1={sx(threshold)} x2={sx(threshold)} y1={0} y2={H - 16} className="threshold" />
          <text x={sx(threshold)} y={H - 4} textAnchor="middle" className="tick">threshold {format(threshold)}</text>
        </g>
      )}
    </svg>
  );
}
