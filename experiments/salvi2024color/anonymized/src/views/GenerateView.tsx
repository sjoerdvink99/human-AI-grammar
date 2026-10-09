import { useEffect, useState } from 'react';
import { ConstraintEditor } from '../components/ConstraintEditor';
import { DataTable } from '../components/DataTable';
import { Legend, ScatterPlot } from '../components/ScatterPlot';
import { generateDataset } from '../engine/generate';
import type { Constraint } from '../engine/types';
import type { AppState } from '../state';

/** Processes 1 and 2: specify constraints → generate r3 → render r4; modify constraints → regenerate (loop). */
export function GenerateView({ app }: { app: AppState }) {
  const { spec, constraints, setConstraints, rounds, setRounds } = app;
  // r2_2 — the human's edit of the constraint list before the tool applies it
  const [draft, setDraft] = useState<Constraint[]>(constraints);
  const [viewRound, setViewRound] = useState<number | null>(null);
  useEffect(() => setDraft(constraints), [constraints]);

  const current = rounds[rounds.length - 1];
  const shown = viewRound !== null ? rounds[viewRound] : current;
  const dirty = JSON.stringify(draft) !== JSON.stringify(constraints);
  const specChanged = current && JSON.stringify(current.spec) !== JSON.stringify(spec);

  // P1 [tool generate] + [tool translate]; P2 [tool modify] — same deterministic generator, new round
  const run = (cs: Constraint[]) => {
    setConstraints(cs);
    const table = generateDataset(spec, cs);
    setRounds([...rounds, { constraints: cs, table, spec }]);
    setViewRound(null);
  };

  return (
    <div className="two-col">
      <section className="panel">
        <h2>Constraints <span className="id">r2*</span></h2>
        <p className="muted small">
          {rounds.length === 0 ? 'Specify the dataset (left) and its constraints, then generate.' : 'Modify constraints and apply to regenerate the dataset.'}
        </p>
        <ConstraintEditor spec={spec} constraints={draft} onChange={setDraft} />
        <div className="buttons sticky">
          {rounds.length === 0 ? (
            <button className="primary" onClick={() => run(draft)}>Generate dataset</button>
          ) : (
            <>
              <button className="primary" disabled={!dirty && !specChanged} onClick={() => run(draft)}>Apply changes</button>
              <button disabled={!dirty} onClick={() => setDraft(constraints)}>Discard edits</button>
            </>
          )}
        </div>
        {dirty && rounds.length > 0 && <p className="hint">Unapplied constraint edits.</p>}
        {specChanged && <p className="hint">The specification changed since the last round.</p>}
      </section>

      <section className="panel">
        <h2>
          Dataset <span className="id">r3</span> and plot <span className="id">r4</span>
          {shown && <span className="muted small"> — round {viewRound !== null ? viewRound + 1 : rounds.length}</span>}
        </h2>
        {!shown ? (
          <div className="empty">No dataset yet.</div>
        ) : (
          <>
            <ScatterPlot table={shown.table} spec={shown.spec} />
            <Legend spec={shown.spec} />
            {rounds.length > 1 && (
              <>
                <h3>Rounds</h3>
                <div className="rounds">
                  {rounds.map((r, i) => (
                    <div key={i} className={`round ${(viewRound ?? rounds.length - 1) === i ? 'active' : ''}`}>
                      <button className="thumb" onClick={() => setViewRound(i === rounds.length - 1 ? null : i)} title="Show this round">
                        <ScatterPlot table={r.table} spec={r.spec} width={150} height={110} compact />
                      </button>
                      <div className="small">
                        Round {i + 1} · {r.constraints.length} constraints
                        {i < rounds.length - 1 && (
                          <button className="link" onClick={() => run(r.constraints)}>restore</button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
            <h3>Rows</h3>
            <DataTable table={shown.table} spec={shown.spec} pageSize={10} />
          </>
        )}
      </section>
    </div>
  );
}
