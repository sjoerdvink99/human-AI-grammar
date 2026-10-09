// Process 10: [human select] inspection_focus and [tool_1 translate] output_data -> output_view.
import type { InspectionFocus, Row, Table } from '../../shared/types';

const isNum = (v: unknown) => typeof v === 'number' && Number.isFinite(v);

export function FocusTabs({ focus, onChange }: { focus: InspectionFocus; onChange: (f: InspectionFocus) => void }) {
  return (
    <div className="seg">
      {(['table', 'stats', 'chart'] as InspectionFocus[]).map((f) => (
        <button key={f} className={focus === f ? 'on' : ''} onClick={() => onChange(f)}>
          {f === 'table' ? 'Table' : f === 'stats' ? 'Column stats' : 'Chart'}
        </button>
      ))}
    </div>
  );
}

/** [tool_1 translate]: output_data + inspection_focus -> output_view */
export function OutputView({ table, focus }: { table: Table; focus: InspectionFocus }) {
  if (focus === 'stats') return <StatsView table={table} />;
  if (focus === 'chart') return <ChartView table={table} />;
  return <TableView table={table} />;
}

export function TableView({ table, limit = 100 }: { table: Table; limit?: number }) {
  return (
    <div className="tablewrap">
      <table>
        <thead>
          <tr>{table.columns.map((c) => <th key={c}>{c}</th>)}</tr>
        </thead>
        <tbody>
          {table.rows.slice(0, limit).map((r, i) => (
            <tr key={i}>{table.columns.map((c) => <td key={c} className={isNum(r[c]) ? 'num' : ''}>{fmt(r[c])}</td>)}</tr>
          ))}
        </tbody>
      </table>
      <div className="muted small">{table.rows.length} rows{table.rows.length > limit ? ` (first ${limit} shown)` : ''}</div>
    </div>
  );
}

function fmt(v: unknown) {
  if (v === null || v === undefined) return <span className="muted">null</span>;
  if (typeof v === 'number') return Number.isInteger(v) ? v : v.toFixed(2);
  return String(v);
}

function StatsView({ table }: { table: Table }) {
  return (
    <div className="tablewrap">
      <table>
        <thead><tr><th>column</th><th>type</th><th>nulls</th><th>distinct</th><th>min</th><th>mean</th><th>max</th></tr></thead>
        <tbody>
          {table.columns.map((c) => {
            const vals = table.rows.map((r) => r[c]);
            const nums = vals.filter(isNum) as number[];
            const numeric = nums.length > 0 && nums.length >= vals.filter((v) => v !== null).length * 0.9;
            return (
              <tr key={c}>
                <td>{c}</td>
                <td>{numeric ? 'number' : 'text'}</td>
                <td className="num">{vals.filter((v) => v === null || v === '').length}</td>
                <td className="num">{new Set(vals.map(String)).size}</td>
                <td className="num">{numeric ? fmt(Math.min(...nums)) : ''}</td>
                <td className="num">{numeric ? fmt(nums.reduce((a, b) => a + b, 0) / nums.length) : ''}</td>
                <td className="num">{numeric ? fmt(Math.max(...nums)) : ''}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Bar chart: first text column as category, first numeric column as value (summed per category). */
function ChartView({ table }: { table: Table }) {
  const numCols = table.columns.filter((c) => table.rows.some((r) => isNum(r[c])) && table.rows.every((r) => r[c] === null || isNum(r[c])));
  const catCols = table.columns.filter((c) => !numCols.includes(c));
  if (!numCols.length) return <p className="muted">No numeric column to chart.</p>;
  const y = numCols.find((c) => !/id$/i.test(c)) ?? numCols[0];
  const x = catCols[0];
  const agg = new Map<string, number>();
  table.rows.forEach((r: Row, i) => {
    const k = x ? String(r[x]) : String(i + 1);
    agg.set(k, (agg.get(k) ?? 0) + ((r[y] as number) ?? 0));
  });
  const data = [...agg.entries()].slice(0, 40);
  const max = Math.max(...data.map((d) => Math.abs(d[1])), 1);
  const W = 520, barH = 20, gap = 6, labelW = 140;
  return (
    <div>
      <div className="muted small">{y} {x ? `by ${x}` : 'per row'}{agg.size > 40 ? ' (first 40)' : ''}</div>
      <svg width={W} height={data.length * (barH + gap) + 4} role="img" aria-label={`Bar chart of ${y}`}>
        {data.map(([k, v], i) => {
          const w = (Math.abs(v) / max) * (W - labelW - 70);
          return (
            <g key={k} transform={`translate(0, ${i * (barH + gap)})`}>
              <text x={labelW - 6} y={barH / 2 + 4} textAnchor="end" className="chart-label">{k.length > 20 ? k.slice(0, 19) + '…' : k}</text>
              <rect x={labelW} y={0} width={Math.max(w, 1)} height={barH} rx={3} className="chart-bar" />
              <text x={labelW + w + 6} y={barH / 2 + 4} className="chart-value">{Number.isInteger(v) ? v : v.toFixed(2)}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
