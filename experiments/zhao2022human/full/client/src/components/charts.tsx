// Small SVG charts shared by the summary, analysis and comparison views.

export function ConfusionMatrix({ classes, m, diff = false, title }: { classes: string[]; m: number[][]; diff?: boolean; title?: string }) {
  const cell = 34, pad = 62;
  const max = Math.max(1, ...m.flat().map(Math.abs));
  // diff mode: blue = the second model is better in that cell (more correct on the diagonal,
  // fewer errors off it), red = worse.
  const color = (v: number, i: number, j: number) => {
    if (diff) {
      if (v === 0) return "#f3f3f3";
      const a = 0.15 + 0.75 * (Math.abs(v) / max);
      const better = i === j ? v > 0 : v < 0;
      return better ? `rgba(33,102,172,${a})` : `rgba(178,24,43,${a})`;
    }
    return `rgba(60,80,160,${0.06 + 0.8 * (v / max)})`;
  };
  const W = pad + classes.length * cell + 40, H = pad + classes.length * cell;
  return (
    <figure className="chart">
      {title && <figcaption>{title}</figcaption>}
      <svg width={W} height={H + 4} role="img" aria-label={title ?? "confusion matrix"}>
        <text x={pad + classes.length * cell + 36} y={pad - 4} fontSize={10} textAnchor="end" fill="#666">pred.</text>
        <text x={8} y={pad + (classes.length * cell) / 2} fontSize={10} textAnchor="middle" fill="#666" transform={`rotate(-90 8 ${pad + (classes.length * cell) / 2})`}>true →</text>
        {classes.map((c, j) => (
          <text key={c} x={pad + j * cell + cell / 2} y={pad - 6} fontSize={10} textAnchor="start" transform={`rotate(-45 ${pad + j * cell + cell / 2} ${pad - 6})`}>{c.length > 10 ? c.slice(0, 9) + "…" : c}</text>
        ))}
        {classes.map((c, i) => (
          <g key={c}>
            <text x={pad - 4} y={pad + i * cell + cell / 2 + 3} fontSize={10} textAnchor="end">{c}</text>
            {classes.map((_, j) => {
              const v = m[i]?.[j] ?? 0;
              const dark = !diff && v / max > 0.55;
              return (
                <g key={j}>
                  <rect x={pad + j * cell} y={pad + i * cell} width={cell - 2} height={cell - 2} fill={color(v, i, j)} stroke={i === j ? "#333" : "none"} strokeWidth={i === j ? 1 : 0} />
                  <text x={pad + j * cell + cell / 2 - 1} y={pad + i * cell + cell / 2 + 3} fontSize={11} textAnchor="middle" fill={dark ? "#fff" : "#222"}>
                    {diff && v > 0 ? `+${v}` : v}
                  </text>
                </g>
              );
            })}
          </g>
        ))}
      </svg>
    </figure>
  );
}

export function Bars({ items, max = 1, format = (v: number) => `${Math.round(v * 100)}%`, title, color = "#4c6ef5" }: {
  items: { label: string; value: number; sub?: string; color?: string }[];
  max?: number;
  format?: (v: number) => string;
  title?: string;
  color?: string;
}) {
  return (
    <figure className="chart bars">
      {title && <figcaption>{title}</figcaption>}
      {items.map((it) => (
        <div className="bar-row" key={it.label}>
          <span className="bar-label">{it.label}</span>
          <span className="bar-track">
            <span className="bar-fill" style={{ width: `${Math.max(0, Math.min(1, it.value / max)) * 100}%`, background: it.color ?? color }} />
          </span>
          <span className="bar-value">{format(it.value)}{it.sub ? <small> {it.sub}</small> : null}</span>
        </div>
      ))}
    </figure>
  );
}
