// tool_1 translate (P10): r23 + r24 → r25 (SVG chart). Deterministic.
import type { ChartType, TableResult } from '../../shared/types.ts';

export function DataTable({ t, max = 100 }: { t: TableResult; max?: number }) {
  return (
    <div className="table-wrap">
      <table>
        <thead><tr>{t.columns.map((c) => <th key={c}>{c}</th>)}</tr></thead>
        <tbody>
          {t.rows.slice(0, max).map((r, i) => (
            <tr key={i}>{r.map((v, j) => <td key={j} className={typeof v === 'number' ? 'num' : ''}>{v === null ? <i>null</i> : typeof v === 'number' ? +v.toFixed(4) : v}</td>)}</tr>
          ))}
        </tbody>
      </table>
      <div className="muted small">{t.rows.length} row{t.rows.length === 1 ? '' : 's'}{t.rows.length > max ? `, showing ${max}` : ''}</div>
    </div>
  );
}

const fmt = (v: number) => (Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(1)}k` : `${+v.toFixed(2)}`);

export function Chart({ t, type, x, y }: { t: TableResult; type: ChartType; x: string; y: string }) {
  if (type === 'table') return <DataTable t={t} />;
  const xi = t.columns.indexOf(x), yi = t.columns.indexOf(y);
  if (xi < 0 || yi < 0) return <div className="empty">Choose x and y columns</div>;
  const pts = t.rows.map((r) => ({ x: r[xi], y: Number(r[yi]) })).filter((p) => !isNaN(p.y)).slice(0, 200);
  if (pts.length === 0) return <div className="empty">Column “{y}” has no numeric values</div>;
  const W = 420, H = 240, L = 48, B = 46, T = 10, R = 10;
  const iw = W - L - R, ih = H - T - B;
  const ys = pts.map((p) => p.y);
  const yMin = Math.min(0, ...ys), yMax = Math.max(...ys, 0) || 1;
  const sy = (v: number) => T + ih - ((v - yMin) / (yMax - yMin)) * ih;
  const ticks = Array.from({ length: 5 }, (_, i) => yMin + ((yMax - yMin) * i) / 4);
  const numericX = type === 'scatter' && pts.every((p) => !isNaN(Number(p.x)));
  let sx: (p: { x: unknown }, i: number) => number;
  if (numericX) {
    const xs = pts.map((p) => Number(p.x));
    const a = Math.min(...xs), b = Math.max(...xs) || a + 1;
    sx = (p) => L + ((Number(p.x) - a) / (b - a || 1)) * iw;
  } else sx = (_p, i) => L + (i + 0.5) * (iw / pts.length);
  const bw = Math.max(2, (iw / pts.length) * 0.7);
  const labelEvery = Math.ceil(pts.length / 12);
  return (
    <svg width={W} height={H} className="chart">
      {ticks.map((v) => (
        <g key={v}>
          <line x1={L} x2={W - R} y1={sy(v)} y2={sy(v)} className="grid" />
          <text x={L - 6} y={sy(v) + 4} textAnchor="end" className="axis">{fmt(v)}</text>
        </g>
      ))}
      {type === 'bar' && pts.map((p, i) => <rect key={i} x={sx(p, i) - bw / 2} y={Math.min(sy(p.y), sy(0))} width={bw} height={Math.abs(sy(0) - sy(p.y))} className="bar"><title>{`${p.x}: ${p.y}`}</title></rect>)}
      {type === 'line' && <polyline points={pts.map((p, i) => `${sx(p, i)},${sy(p.y)}`).join(' ')} className="line" />}
      {(type === 'line' || type === 'scatter') && pts.map((p, i) => <circle key={i} cx={sx(p, i)} cy={sy(p.y)} r={3} className="dot"><title>{`${p.x}: ${p.y}`}</title></circle>)}
      {!numericX && pts.map((p, i) => (i % labelEvery === 0 ? <text key={i} x={sx(p, i)} y={H - B + 14} textAnchor="end" transform={`rotate(-35 ${sx(p, i)} ${H - B + 14})`} className="axis">{String(p.x).slice(0, 14)}</text> : null))}
      <line x1={L} x2={W - R} y1={sy(0)} y2={sy(0)} className="baseline" />
      <text x={W - R} y={H - 2} textAnchor="end" className="axis-title">{x}</text>
      <text x={4} y={T + 8} className="axis-title">{y}</text>
    </svg>
  );
}
