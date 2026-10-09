import type { RoomTable } from '../../shared/types';
import { CATEGORY_COLOR } from './PlanView';

/** Shows r10 (one table per room). If `previous` is given, cells that changed are highlighted. */
export default function RoomTables({ tables, previous }: { tables: RoomTable[]; previous?: RoomTable[] }) {
  return (
    <div className="tables">
      {tables.map((t) => {
        const prev = previous?.find((p) => p.room === t.room);
        return (
          <div key={t.room} className="table-card">
            <h4>{t.room} <span className="muted">({t.rows.length})</span></h4>
            <table>
              <thead>
                <tr>{t.columns.map((c) => <th key={c}>{c}</th>)}</tr>
              </thead>
              <tbody>
                {t.rows.map((r) => {
                  const pr = prev?.rows.find((x) => x.zoneId === r.zoneId);
                  return (
                    <tr key={r.zoneId}>
                      {t.columns.map((c) => {
                        const v = r[c];
                        const changed = pr && pr[c] !== v;
                        const shown = c === 'confidence' ? Number(v).toFixed(2) : c === 'transcript' ? (String(v) || '—') : String(v);
                        return (
                          <td key={c} className={`${changed ? 'changed' : ''} ${c === 'transcript' ? 'wrap' : ''}`} title={changed ? `was ${String(pr![c])}` : undefined}>
                            {c === 'category' ? <span className="chip" style={{ background: CATEGORY_COLOR[String(v)] }}>{shown}</span> : shown}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        );
      })}
    </div>
  );
}
