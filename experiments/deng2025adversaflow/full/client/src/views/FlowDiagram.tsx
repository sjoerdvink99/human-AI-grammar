import type { FlowData, Focus } from '../extract';

/** Node-link flow diagram (Sankey-style) used for training_flow and validation_flow. */
export function FlowDiagram({
  data,
  width = 640,
  height = 230,
  onSelect,
  isSelected,
}: {
  data: FlowData;
  width?: number;
  height?: number;
  onSelect: (f: Focus) => void;
  isSelected: (f: Focus) => boolean;
}) {
  if (!data.columns.length) return <div className="empty">No iterations yet.</div>;
  const padTop = 18;
  const nodeW = 14;
  const gap = 6;
  const left = 86;
  const right = 20;
  const colX = (c: number) =>
    data.columns.length === 1 ? left : left + (c * (width - left - right - nodeW)) / (data.columns.length - 1);
  const colTotals = data.columns.map((_, c) => data.nodes.filter((n) => n.col === c));
  const maxTotal = Math.max(...colTotals.map((ns) => ns.reduce((s, n) => s + n.value, 0) + gap * 0));
  const maxNodes = Math.max(...colTotals.map((ns) => ns.length));
  const k = (height - padTop - 6 - gap * (maxNodes - 1)) / Math.max(1, maxTotal);
  const pos = new Map<string, { x: number; y: number; h: number; out: number; in: number }>();
  colTotals.forEach((ns) => {
    let y = padTop;
    for (const n of ns) {
      const h = Math.max(2, n.value * k);
      pos.set(n.id, { x: colX(n.col), y, h, out: 0, in: 0 });
      y += h + gap;
    }
  });
  return (
    <svg width={width} height={height} className="flow">
      {data.columns.map((it, c) => (
        <text key={it} x={colX(c) + nodeW / 2} y={11} textAnchor="middle" className="axis-label">
          iter {it}
        </text>
      ))}
      {data.links.map((l) => {
        const a = pos.get(l.source);
        const b = pos.get(l.target);
        if (!a || !b) return null;
        const w = Math.max(1, l.value * k);
        const y0 = a.y + a.out + w / 2;
        const y1 = b.y + b.in + w / 2;
        a.out += w;
        b.in += w;
        const x0 = a.x + nodeW;
        const x1 = b.x;
        const mx = (x0 + x1) / 2;
        const sel = isSelected(l.focus);
        return (
          <path
            key={l.source + l.target}
            d={`M${x0},${y0} C${mx},${y0} ${mx},${y1} ${x1},${y1}`}
            stroke={l.color}
            strokeWidth={w}
            fill="none"
            opacity={sel ? 0.85 : 0.35}
            className="link"
            onClick={() => onSelect(l.focus)}
          >
            <title>{l.title}</title>
          </path>
        );
      })}
      {data.nodes.map((n) => {
        const p = pos.get(n.id)!;
        const sel = isSelected(n.focus);
        let yy = p.y;
        return (
          <g key={n.id} className="node" onClick={() => onSelect(n.focus)}>
            <rect x={p.x - 2} y={p.y - 1} width={nodeW + 4} height={p.h + 2} fill={n.color} opacity={0.9} rx={2} />
            {n.segments
              ? n.segments.map((s) => {
                  const h = (s.value / n.value) * p.h;
                  const r = <rect key={s.label} x={p.x + 2} y={yy} width={nodeW - 4} height={h} fill={s.color} />;
                  yy += h;
                  return r;
                })
              : null}
            {sel && <rect x={p.x - 4} y={p.y - 3} width={nodeW + 8} height={p.h + 6} fill="none" stroke="#111" strokeWidth={2} rx={3} />}
            {n.col === 0 && p.h > 7 && (
              <text x={p.x - 6} y={p.y + p.h / 2 + 4} textAnchor="end" className="node-label">
                {n.label}
              </text>
            )}
            <title>
              {n.label}: {n.value}
              {n.segments ? ' (' + n.segments.map((s) => `${s.label} ${s.value}`).join(', ') + ')' : ''}
            </title>
          </g>
        );
      })}
    </svg>
  );
}
