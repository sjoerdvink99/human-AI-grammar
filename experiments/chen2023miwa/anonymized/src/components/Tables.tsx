// Table views for r2 (dataset), r5 / r5_2 (mark tables), and r3* hint editor.
import type { Channel, Dataset, EncodingHint, MarkRow } from '../types';
import { CHANNELS } from '../types';

const r = (v: number) => Math.round(v * 100) / 100;

export function DatasetTable({ dataset, highlight }: { dataset: Dataset; highlight?: Set<number> }) {
  return (
    <div className="table-wrap">
      <table>
        <thead><tr><th>#</th>{dataset.columns.map((c) => <th key={c}>{c}</th>)}</tr></thead>
        <tbody>
          {dataset.rows.map((row, i) => (
            <tr key={i} className={highlight?.has(i) ? 'hl' : ''}>
              <td className="num">{i + 1}</td>
              {dataset.columns.map((c) => <td key={c}>{row[c]}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function MarkTable({ marks, showDatum = true, rows }: { marks: MarkRow[]; showDatum?: boolean; rows?: Record<string, string>[] }) {
  if (!marks.length) return <p className="muted">No marks.</p>;
  const tag = marks[0].tag;
  const geo: (keyof MarkRow)[] = tag === 'rect' ? ['x', 'y', 'width', 'height'] : tag === 'circle' ? ['cx', 'cy', 'r'] : ['cx', 'cy'];
  const bound = rows ?? (showDatum ? marks.map((m) => m.datum) : []);
  const datumCols = bound.length ? Object.keys(bound[0] ?? {}) : [];
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>mark</th>
            {geo.map((g) => <th key={g}>{g}</th>)}
            <th>fill</th>
            {datumCols.map((c) => <th key={c} className="datum">{c}</th>)}
          </tr>
        </thead>
        <tbody>
          {marks.map((m, i) => (
            <tr key={i}>
              <td className="num">{m.tag} {i + 1}</td>
              {geo.map((g) => <td key={g} className="num">{r(m[g] as number)}</td>)}
              <td><span className="swatch" style={{ background: m.fill }} />{m.fill}</td>
              {datumCols.map((c) => <td key={c} className="datum">{bound[i]?.[c]}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** P1 human specify: r3* hints — which data field drives which visual channel. */
export function HintEditor({ hints, columns, onChange }: { hints: EncodingHint[]; columns: string[]; onChange: (h: EncodingHint[]) => void }) {
  const used = new Set(hints.map((h) => h.channel));
  const free = CHANNELS.filter((c) => !used.has(c));
  const set = (i: number, patch: Partial<EncodingHint>) => onChange(hints.map((h, j) => (j === i ? { ...h, ...patch } : h)));
  return (
    <div className="hints">
      {hints.map((h, i) => (
        <div className="hint" key={i}>
          <select value={h.channel} onChange={(e) => set(i, { channel: e.target.value as Channel })} aria-label="channel">
            {CHANNELS.filter((c) => c === h.channel || !used.has(c)).map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <span className="arrow">←</span>
          <select value={h.field} onChange={(e) => set(i, { field: e.target.value })} aria-label="field">
            <option value="">choose a field…</option>
            {columns.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <button className="icon" title="Remove hint" onClick={() => onChange(hints.filter((_, j) => j !== i))}>×</button>
        </div>
      ))}
      {free.length > 0 && (
        <button className="ghost" onClick={() => onChange([...hints, { channel: free[0], field: '' }])}>+ add channel hint</button>
      )}
    </div>
  );
}
