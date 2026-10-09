// Process 5: r1* + r13 -[human evaluate]-> r14 -[tool_2 compose]-> r15
// Process 6: r6* + r13 -[human evaluate]-> r16 -[tool_2 compose]-> r17
import { useState } from 'react';
import type { AggregateTable, Modality, RatingRow, RatingSession } from '../../shared/types.ts';
import { api } from '../api.ts';
import type { ViewProps } from '../App.tsx';
import { ErrorLine, Step, TargetHeader, soundPool, useAsync } from '../components.tsx';

const IDS = { image: ['r14', 'r15'], sound: ['r16', 'r17'] } as const;

export function RatingView({ db, setDb, modality }: ViewProps & { modality: Modality }) {
  const [sessionId, aggId] = IDS[modality];
  const targets = modality === 'image' ? db.items.map((i) => i.id) : soundPool(db).map((s) => s.id);
  const [rater, setRater] = useState('');
  const [values, setValues] = useState<Record<string, number>>({});
  const a = useAsync();
  const agg = db.aggregates[modality];
  const key = (t: string, d: string) => `${t}|${d}`;

  if (db.descriptors.length === 0) return <p className="muted">Choose descriptors first (tab 4).</p>;
  if (targets.length === 0) return <p className="muted">No {modality}s to rate yet (tab 1).</p>;

  const filled = Object.keys(values).length;
  const total = targets.length * db.descriptors.length;
  const submit = () =>
    a.run(async () => {
      const rows: RatingRow[] = Object.entries(values).map(([k, value]) => {
        const [targetId, descriptor] = k.split('|');
        return { targetId, descriptor, value };
      });
      const r = await api.post<{ session: RatingSession; aggregate: AggregateTable }>(`/api/ratings/${modality}`, { rater, rows });
      setDb((d) => ({ ...d, sessions: [...d.sessions, r.session], aggregates: { ...d.aggregates, [modality]: r.aggregate } }));
      setValues({});
    });

  return (
    <div>
      <Step id={`→ ${sessionId}_1`} actor="human evaluate" title={`Rate each ${modality} on every descriptor (1 = not at all, 7 = very)`}>
        <div className="row">
          <label>
            Rater <input value={rater} onChange={(e) => setRater(e.target.value)} placeholder="your name or code" />
          </label>
          <span className="muted">
            {filled}/{total} cells
          </span>
        </div>
        <div className="table-scroll">
          <table className="rating">
            <thead>
              <tr>
                <th>{modality}</th>
                {db.descriptors.map((d) => (
                  <th key={d}>{d}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {targets.map((t) => (
                <tr key={t}>
                  <td><TargetHeader db={db} modality={modality} id={t} /></td>
                  {db.descriptors.map((d) => (
                    <td key={d}>
                      <div className="likert" role="radiogroup" aria-label={`${d} rating`}>
                        {[1, 2, 3, 4, 5, 6, 7].map((v) => (
                          <button
                            key={v}
                            role="radio"
                            aria-checked={values[key(t, d)] === v}
                            className={values[key(t, d)] === v ? 'on' : ''}
                            onClick={() => setValues((x) => ({ ...x, [key(t, d)]: v }))}
                          >
                            {v}
                          </button>
                        ))}
                      </div>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="row">
          <button disabled={filled === 0 || a.busy} onClick={submit}>
            Submit session{filled < total ? ' (partial)' : ''}
          </button>
        </div>
        <ErrorLine error={a.error} />
      </Step>

      <Step id={`${sessionId} → ${aggId}_1`} actor="tool_2 compose" title="Aggregated ratings across sessions">
        {!agg || agg.rows.length === 0 ? (
          <p className="muted">No sessions yet.</p>
        ) : (
          <>
            <p className="muted">
              {agg.sessions} session(s), composed {new Date(agg.composedAt).toLocaleString()}
            </p>
            <AggregateGrid table={agg} db={db} modality={modality} descriptors={db.descriptors} />
          </>
        )}
      </Step>
    </div>
  );
}

export function AggregateGrid({
  table,
  db,
  modality,
  descriptors,
}: { table: AggregateTable; descriptors: string[] } & Pick<ViewProps, 'db'> & { modality: Modality }) {
  const ids = [...new Set(table.rows.map((r) => r.targetId))];
  const descs = descriptors.filter((d) => table.rows.some((r) => r.descriptor === d));
  return (
    <div className="table-scroll">
      <table className="agg">
        <thead>
          <tr>
            <th />
            {descs.map((d) => (
              <th key={d}>{d}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {ids.map((id) => (
            <tr key={id}>
              <td><TargetHeader db={db} modality={modality} id={id} /></td>
              {descs.map((d) => {
                const r = table.rows.find((x) => x.targetId === id && x.descriptor === d);
                if (!r) return <td key={d} className="muted">–</td>;
                const t = (r.mean - 1) / 6;
                return (
                  <td key={d} style={{ background: `rgba(49,130,206,${0.08 + t * 0.6})` }} title={`sd ${r.sd}, n ${r.n}`}>
                    {r.mean.toFixed(1)} <small>n{r.n}</small>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
