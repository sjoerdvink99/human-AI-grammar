// tool_4 (spreadsheet interface): pain_point_counts → pain_point_sheet.
import { useState } from 'react';
import type { CountTable } from '../api';

const colLetter = (i: number) => String.fromCharCode(65 + (i % 26)).repeat(Math.floor(i / 26) + 1);

export const periodLabel = (t: CountTable) => ({ day: 'Day', week: 'Week of', month: 'Month' })[t.granularity ?? 'month'];

export function toCsv(t: CountTable) {
  const esc = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const lines = [[periodLabel(t), ...t.columns].map(esc).join(',')];
  for (const r of t.rows) lines.push([r.period, ...t.columns.map((c) => String(r.counts[c]))].join(','));
  lines.push(['Total', ...t.columns.map((c) => String(t.totals[c]))].join(','));
  return lines.join('\n');
}

export default function Sheet({ table, name }: { table: CountTable; name: string }) {
  const [cell, setCell] = useState<[number, number] | null>(null);
  const header = [periodLabel(table), ...table.columns];
  const body: (string | number)[][] = [
    ...table.rows.map((r) => [r.period, ...table.columns.map((c) => r.counts[c])]),
    ['Total', ...table.columns.map((c) => table.totals[c])],
  ];
  const max = Math.max(1, ...table.rows.flatMap((r) => Object.values(r.counts)));
  const cellRef = cell ? `${colLetter(cell[1])}${cell[0] + 2}` : '';
  const cellVal = cell ? String(body[cell[0]][cell[1]]) : '';

  return (
    <div className="sheet">
      <div className="sheet-bar">
        <span className="cellref">{cellRef || '—'}</span>
        <span className="fx">fx</span>
        <span className="cellval">{cellVal}</span>
        <div className="spacer" />
        <button className="small ghost" onClick={() => {
          const blob = new Blob([toCsv(table)], { type: 'text/csv' });
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = `${name.replace(/[^a-z0-9]+/gi, '_')}.csv`;
          a.click();
        }}>Export CSV</button>
      </div>
      <div className="sheet-scroll">
        <table>
          <thead>
            <tr><th className="corner" />{header.map((_, i) => <th key={i} className="colhead">{colLetter(i)}</th>)}</tr>
            <tr><th className="rowhead">1</th>{header.map((h, i) => <th key={i} className="hcell">{h}</th>)}</tr>
          </thead>
          <tbody>
            {body.map((row, r) => (
              <tr key={r} className={r === body.length - 1 ? 'total' : ''}>
                <th className="rowhead">{r + 2}</th>
                {row.map((v, c) => (
                  <td key={c}
                    className={`${cell?.[0] === r && cell?.[1] === c ? 'sel' : ''} ${c > 0 ? 'num' : ''}`}
                    style={c > 0 && r < body.length - 1 && Number(v) > 0 ? { background: `rgba(220, 80, 60, ${0.08 + 0.5 * (Number(v) / max)})` } : undefined}
                    onClick={() => setCell([r, c])}>{v}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
