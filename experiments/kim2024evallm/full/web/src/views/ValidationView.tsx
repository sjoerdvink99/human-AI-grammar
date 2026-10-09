import { useState } from 'react';
import type { GroundTruth, Verdict } from '../../../shared/types';
import { useApp } from '../App';
import { api } from '../api';
import { Spinner, VerdictBadge } from '../components/common';
import { fmtPct } from '../components/charts';
import { aggregateComparisons } from '../../../shared/stats';

/** Process 9: Create a validation set and validate the evaluator. */
export function ValidationView() {
  const { ws, editable, refresh, setError, flush } = useApp();
  const v = ws.validation;
  const rounds = ws.runs.filter((r) => r.source === 'generated' && r.outputs.length > 0);
  const [runId, setRunId] = useState(rounds[rounds.length - 1]?.id ?? '');
  const run = rounds.find((r) => r.id === runId);
  const criteria = editable.criteria.filter((c) => c.name.trim() && c.description.trim());
  const selection = v.samples.map((s) => {
    const [rid, iid] = s.id.split(':');
    return { runId: rid, inputId: iid };
  });
  const inSet = (rid: string, iid: string) => v.samples.some((s) => s.id === `${rid}:${iid}`);

  const setSelection = async (next: { runId: string; inputId: string }[]) => {
    try {
      await api.setValidationSamples(next);
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const annotate = async (sampleId: string, criterionId: string, verdict: Verdict) => {
    const gt: GroundTruth = { ...v.groundTruth, [sampleId]: { ...(v.groundTruth[sampleId] ?? {}), [criterionId]: verdict } };
    await api.setGroundTruth(gt);
    await refresh();
  };

  const evaluatorComparisons = aggregateComparisons(v.evaluations);
  const annotatedCount = v.samples.filter((s) => Object.keys(v.groundTruth[s.id] ?? {}).length).length;

  return (
    <div className="page">
      <section className="card">
        <h3>1 · Select validation samples</h3>
        {rounds.length === 0 ? (
          <p className="muted">Generate outputs in the Workspace first.</p>
        ) : (
          <>
            <label>
              From round{' '}
              <select value={runId} onChange={(e) => setRunId(e.target.value)}>
                {rounds.map((r, i) => (
                  <option key={r.id} value={r.id}>
                    Round {ws.runs.filter((x) => x.source === 'generated').indexOf(r) + 1 || i + 1} — {r.promptTemplates.map((t) => t.name).join(' vs ')}
                  </option>
                ))}
              </select>
            </label>
            <ul className="input-list">
              {run?.inputs.map((input) => {
                const checked = inSet(run.id, input.id);
                return (
                  <li
                    key={input.id}
                    className={checked ? 'checked' : ''}
                    onClick={() =>
                      setSelection(
                        checked
                          ? selection.filter((s) => !(s.runId === run.id && s.inputId === input.id))
                          : [...selection, { runId: run.id, inputId: input.id }],
                      )
                    }
                  >
                    <input type="checkbox" readOnly checked={checked} />
                    <span className="input-text">{input.text}</span>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </section>

      <section className="card">
        <div className="row-between">
          <h3>2 · Annotate ground truth</h3>
          <span className="small muted">
            {annotatedCount}/{v.samples.length} samples annotated
          </span>
        </div>
        {v.samples.length === 0 && <p className="muted">No validation samples selected.</p>}
        {v.samples.map((s) => (
          <div key={s.id} className="val-sample">
            <div className="prose input-box">{s.input}</div>
            <div className="two-col">
              <div>
                <div className="eyebrow">
                  <span className="pill pill-A">A</span>
                </div>
                <div className="prose">{s.outputA}</div>
              </div>
              <div>
                <div className="eyebrow">
                  <span className="pill pill-B">B</span>
                </div>
                <div className="prose">{s.outputB}</div>
              </div>
            </div>
            <table className="annot">
              <tbody>
                {criteria.map((c) => {
                  const truth = v.groundTruth[s.id]?.[c.id];
                  const model = evaluatorComparisons.find((x) => x.inputId === s.id && x.criterionId === c.id);
                  return (
                    <tr key={c.id}>
                      <td title={c.description}>{c.name}</td>
                      <td>
                        <div className="segmented">
                          {(['A', 'tie', 'B'] as Verdict[]).map((opt) => (
                            <button key={opt} className={truth === opt ? 'active' : ''} onClick={() => void annotate(s.id, c.id, opt)}>
                              {opt === 'tie' ? 'Tie' : `${opt} better`}
                            </button>
                          ))}
                        </div>
                      </td>
                      <td>
                        {model && (
                          <span className="small">
                            evaluator: <VerdictBadge verdict={model.winner} small /> {truth ? (model.winner === truth ? '✓' : '✗') : ''}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ))}
      </section>

      <section className="card">
        <div className="row-between">
          <h3>3 · Validate the evaluator</h3>
          <button
            className="primary"
            disabled={v.status === 'running' || !annotatedCount}
            onClick={async () => {
              try {
                await flush();
                await api.runValidation();
                await refresh();
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            {v.status === 'running' ? (
              <>
                <Spinner /> Evaluating…
              </>
            ) : (
              `Run evaluator (${editable.evaluationSettings.evaluatorModel}) on validation set`
            )}
          </button>
        </div>
        {v.error && <div className="error-inline">{v.error}</div>}
        {v.accuracy.length > 0 && (
          <table className="acc">
            <thead>
              <tr>
                <th>Criterion</th>
                <th>Accuracy</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {v.accuracy.map((a) => (
                <tr key={a.criterionId}>
                  <td>{criteria.find((c) => c.id === a.criterionId)?.name ?? a.criterionId}</td>
                  <td className="acc-bar">
                    <div className="score-track">
                      <div className="score-fill" style={{ width: fmtPct(a.accuracy), background: '#257de0' }} />
                    </div>
                  </td>
                  <td>
                    {a.total ? `${fmtPct(a.accuracy)} (${a.correct}/${a.total})` : <span className="muted">not annotated</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
