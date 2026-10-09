// r4 encoding table. Read-only after extraction; editable in P4 (human modify -> r4_2).
import type { EncodingRow, EncodingTable as Enc, FieldType, MarkType, ScaleType } from '../types';
import { SCALE_TYPES } from '../types';

const NUMERIC: ScaleType[] = ['linear', 'sqrt', 'log'];

function parseList(text: string, numeric: boolean): (string | number)[] {
  return text.split(',').map((s) => s.trim()).filter((s) => s !== '').map((s) => (numeric && Number.isFinite(Number(s)) ? Number(s) : s));
}

/** A comma-list input that keeps its own text while typing and commits on blur. */
function ListCell({ value, numeric, onCommit, disabled }: { value: (string | number)[]; numeric: boolean; onCommit: (v: (string | number)[]) => void; disabled: boolean }) {
  return (
    <input
      key={value.join(',')}
      className="cell-input"
      defaultValue={value.join(', ')}
      disabled={disabled}
      onBlur={(e) => onCommit(parseList(e.target.value, numeric))}
      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
    />
  );
}

interface Props {
  table: Enc;
  columns: string[];
  editable: boolean;
  changed?: (row: EncodingRow, key: keyof EncodingRow) => boolean;
  onChange?: (t: Enc) => void;
}

export function EncodingTable({ table, columns, editable, changed, onChange }: Props) {
  const setRow = (i: number, patch: Partial<EncodingRow>) =>
    onChange?.({ ...table, rows: table.rows.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  const cls = (row: EncodingRow, k: keyof EncodingRow) => (changed?.(row, k) ? 'changed' : '');
  return (
    <div>
      <div className="enc-meta">
        <label>mark&nbsp;
          <select disabled={!editable} value={table.mark} onChange={(e) => onChange?.({ ...table, mark: e.target.value as MarkType })}>
            <option value="bar">bar</option><option value="point">point</option><option value="line">line</option>
          </select>
        </label>
        {table.mark === 'bar' && (
          <label>orientation&nbsp;
            <select disabled={!editable} value={table.orientation} onChange={(e) => onChange?.({ ...table, orientation: e.target.value as Enc['orientation'] })}>
              <option value="vertical">vertical</option><option value="horizontal">horizontal</option>
            </select>
          </label>
        )}
        <span className="muted">canvas {table.width} × {table.height}px</span>
      </div>
      <div className="table-wrap">
        <table className="enc">
          <thead>
            <tr><th>channel</th><th>field</th><th>type</th><th>scale</th><th>domain</th><th>range</th><th>band</th><th title="R² of the extracted mapping">fit</th></tr>
          </thead>
          <tbody>
            {table.rows.map((row, i) => (
              <tr key={row.channel}>
                <td><b>{row.channel}</b></td>
                <td className={cls(row, 'field')}>
                  {editable ? (
                    <select value={row.field} onChange={(e) => {
                      const field = e.target.value;
                      setRow(i, field ? { field, type: row.type === 'none' ? 'nominal' as FieldType : row.type } : { field: '', type: 'none', scale: 'constant', range: row.range.slice(0, 1) });
                    }}>
                      <option value="">(constant)</option>
                      {columns.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  ) : (row.field || <span className="muted">(constant)</span>)}
                </td>
                <td className={cls(row, 'type')}>
                  {editable && row.field ? (
                    <select value={row.type} onChange={(e) => setRow(i, { type: e.target.value as FieldType })}>
                      <option value="quantitative">quantitative</option><option value="temporal">temporal</option><option value="nominal">nominal</option>
                    </select>
                  ) : <span className="muted">{row.type}</span>}
                </td>
                <td className={cls(row, 'scale')}>
                  {editable ? (
                    <select value={row.scale} onChange={(e) => setRow(i, { scale: e.target.value as ScaleType })}>
                      {SCALE_TYPES.map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                  ) : row.scale}
                </td>
                <td className={cls(row, 'domain')}>
                  {editable ? <ListCell value={row.domain} numeric={NUMERIC.includes(row.scale)} disabled={row.scale === 'constant'} onCommit={(domain) => setRow(i, { domain })} />
                    : <span className="list">{row.domain.join(', ')}</span>}
                </td>
                <td className={cls(row, 'range')}>
                  {editable ? <ListCell value={row.range} numeric={row.channel !== 'color'} disabled={false} onCommit={(range) => setRow(i, { range })} />
                    : <span className="list">{row.range.map((v, k) => (
                      <span key={k}>{k > 0 && ', '}{typeof v === 'string' && v.startsWith('#') && <span className="swatch" style={{ background: v }} />}{v}</span>
                    ))}</span>}
                </td>
                <td className={cls(row, 'bandwidth')}>
                  {editable && row.scale === 'band' ? (
                    <input className="cell-input narrow" type="number" defaultValue={row.bandwidth ?? 0} key={row.bandwidth ?? 0}
                      onBlur={(e) => setRow(i, { bandwidth: Number(e.target.value) })} />
                  ) : row.bandwidth ?? ''}
                </td>
                <td className={`num ${row.fit !== null && row.fit < 0.98 ? 'bad' : ''}`}>{row.fit ?? ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
