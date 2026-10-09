// Process 1: direct assessment workspace (+ process 3 bulk panel).
import { useState } from 'react';
import type { DirectResults, RunEvent } from '../shared/types.ts';
import { validateDirectCriteria } from '../shared/tools.ts';
import { streamRun } from './api.ts';
import {
  Badge,
  ContextEditor,
  DIRECT_STEPS,
  EvaluatorSelect,
  ProgressSteps,
  ScoreBars,
  Summary,
  type StepStatus,
} from './components.tsx';
import { usePersistent, type DirectRound, type DirectWorkspace } from './state.ts';
import { BulkPanel } from './Bulk.tsx';

export function DirectMode({ ws, setWs }: { ws: DirectWorkspace; setWs: (f: (w: DirectWorkspace) => DirectWorkspace) => void }) {
  const [rounds, setRounds] = usePersistent<DirectRound[]>('systemx.direct.rounds', []);
  const [viewing, setViewing] = useState<number | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<StepStatus>({});
  const [liveAssessments, setLiveAssessments] = useState<Record<number, string>>({});

  const current = viewing != null ? rounds.find((r) => r.id === viewing) : rounds[rounds.length - 1];
  const results = current?.results;
  const stale = current && viewing == null && JSON.stringify(current.inputs) !== JSON.stringify(ws);
  const optionNames = ws.criteria.options.map((o) => o.name.trim()).filter(Boolean);
  const critErrors = validateDirectCriteria(ws.criteria);
  const respErrors = ws.responses.some((r) => !r.trim()) ? ['Every response needs text.'] : [];

  const update = (patch: Partial<DirectWorkspace>) => setWs((w) => ({ ...w, ...patch }));
  const setCriteria = (patch: Partial<DirectWorkspace['criteria']>) => setWs((w) => ({ ...w, criteria: { ...w.criteria, ...patch } }));
  const setOption = (i: number, patch: Partial<{ name: string; description: string }>) =>
    setWs((w) => {
      const old = w.criteria.options[i].name;
      const options = w.criteria.options.map((o, j) => (j === i ? { ...o, ...patch } : o));
      // Keep expected labels pointing at a renamed option.
      const expected = patch.name !== undefined ? w.expected.map((e) => (e === old ? patch.name! : e)) : w.expected;
      return { ...w, criteria: { ...w.criteria, options }, expected };
    });

  async function run() {
    setError(null);
    setRunning(true);
    setStatus({});
    setLiveAssessments({});
    setViewing(null);
    const inputs = structuredClone(ws);
    try {
      const value = await streamRun<DirectResults>('/api/direct/run', inputs, (e: RunEvent) => {
        if (e.type === 'step')
          setStatus((s) => ({ ...s, [e.step]: { status: e.status, count: s[e.step]?.count ?? 0 } }));
        if (e.type === 'item') {
          setStatus((s) => ({ ...s, [e.step]: { status: 'start', count: (s[e.step]?.count ?? 0) + 1 } }));
          if (e.step === 'generate') setLiveAssessments((a) => ({ ...a, [e.index]: String(e.value) }));
        }
      });
      setRounds((rs) => [...rs, { id: Date.now(), at: new Date().toLocaleString(), inputs, results: value }]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="mode">
      <aside className="side">
        <div className="panel-section">
          <h3>Criteria</h3>
          <label className="field">
            <span className="field-label">Name</span>
            <input value={ws.criteria.name} placeholder="e.g. Professional tone" onChange={(e) => setCriteria({ name: e.target.value })} />
          </label>
          <label className="field">
            <span className="field-label">Description (question for the judge)</span>
            <textarea rows={3} value={ws.criteria.description} placeholder="e.g. Is the tone of the email professional?" onChange={(e) => setCriteria({ description: e.target.value })} />
          </label>
          <span className="field-label">Options</span>
          {ws.criteria.options.map((o, i) => (
            <div key={i} className="option-edit">
              <div className="row">
                <input className="opt-name" value={o.name} placeholder="option" onChange={(e) => setOption(i, { name: e.target.value })} />
                <button
                  className="icon"
                  title="Remove option"
                  disabled={ws.criteria.options.length <= 2}
                  onClick={() =>
                    setWs((w) => ({
                      ...w,
                      criteria: { ...w.criteria, options: w.criteria.options.filter((_, j) => j !== i) },
                      expected: w.expected.map((e) => (e === o.name ? null : e)),
                    }))
                  }
                >
                  ×
                </button>
              </div>
              <textarea rows={2} value={o.description} placeholder="what this option means" onChange={(e) => setOption(i, { description: e.target.value })} />
            </div>
          ))}
          <button className="link" onClick={() => setCriteria({ options: [...ws.criteria.options, { name: '', description: '' }] })}>
            + Add option
          </button>
        </div>
        <ContextEditor value={ws.context} onChange={(context) => update({ context })} />
        <div className="panel-section">
          <EvaluatorSelect value={ws.evaluator} onChange={(evaluator) => update({ evaluator })} disabled={running} />
        </div>
      </aside>

      <main className="main">
        <div className="toolbar">
          <h2>Responses</h2>
          <div className="spacer" />
          {[...critErrors, ...respErrors].length > 0 && <span className="warn-text">{[...critErrors, ...respErrors][0]}</span>}
          <button className="primary" disabled={running || critErrors.length > 0 || respErrors.length > 0} onClick={run}>
            {running ? 'Evaluating…' : rounds.length ? 'Evaluate again' : 'Evaluate'}
          </button>
        </div>
        {running && <ProgressSteps steps={DIRECT_STEPS} status={status} total={ws.responses.length} />}
        {error && (
          <div className="error">
            {error} <button className="link" onClick={run}>Retry</button>
          </div>
        )}
        {stale && !running && <div className="note">Inputs changed since the last round — results below are from the previous inputs. Evaluate again to refresh.</div>}
        {viewing != null && (
          <div className="note">
            Viewing round from {current?.at}. <button className="link" onClick={() => setViewing(null)}>Back to latest</button>
          </div>
        )}

        {ws.responses.map((resp, i) => {
          const row = viewing == null && stale ? undefined : results?.rows[i];
          const shownRow = viewing != null ? results?.rows[i] : row;
          return (
            <div key={i} className="card">
              <div className="card-head">
                <b>Response {i + 1}</b>
                <div className="spacer" />
                <button
                  className="icon"
                  title="Remove response"
                  disabled={ws.responses.length <= 1}
                  onClick={() => update({ responses: ws.responses.filter((_, j) => j !== i), expected: ws.expected.filter((_, j) => j !== i) })}
                >
                  ×
                </button>
              </div>
              <textarea
                rows={4}
                value={viewing != null ? current?.inputs.responses[i] ?? '' : resp}
                readOnly={viewing != null}
                onChange={(e) => update({ responses: ws.responses.map((r, j) => (j === i ? e.target.value : r)) })}
              />
              <div className="assign">
                <span className="field-label">Expected:</span>
                {optionNames.map((n) => (
                  <button
                    key={n}
                    className={'chip' + (ws.expected[i] === n ? ' on' : '')}
                    onClick={() => update({ expected: ws.expected.map((e, j) => (j === i ? (e === n ? null : n) : e)) })}
                  >
                    {n}
                  </button>
                ))}
              </div>
              {running && liveAssessments[i] && (
                <details className="live" open>
                  <summary>Judge assessment (streaming results)</summary>
                  <pre>{liveAssessments[i]}</pre>
                </details>
              )}
              {shownRow && !running && <DirectResultView row={shownRow} />}
            </div>
          );
        })}
        <button className="link" onClick={() => update({ responses: [...ws.responses, ''], expected: [...ws.expected, null] })}>
          + Add response
        </button>

        {results && !running && (
          <section className="section">
            <h2>Results</h2>
            <Summary s={results.summary} label="responses" />
            <table className="table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Expected</th>
                  <th>Judgment</th>
                  <th>Reordered</th>
                  <th>Agreement</th>
                  <th>Positional bias</th>
                  <th>Explanation</th>
                </tr>
              </thead>
              <tbody>
                {results.rows.map((r) => (
                  <tr key={r.responseIndex}>
                    <td>{r.responseIndex + 1}</td>
                    <td>{r.expected ?? '—'}</td>
                    <td>{r.judgment}</td>
                    <td>{r.reorderedJudgment}</td>
                    <td>{r.agreement == null ? '—' : r.agreement ? '✓' : '✗'}</td>
                    <td>{r.positionalBias ? 'yes' : 'no'}</td>
                    <td className="expl">{r.explanation}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        {rounds.length > 0 && (
          <section className="section">
            <h2>Rounds</h2>
            <p className="hint">Each evaluation is kept so you can compare how changes to the criteria affected the judge.</p>
            <table className="table rounds">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Criteria</th>
                  <th>Judge</th>
                  <th>Agreement</th>
                  <th>Bias</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {[...rounds].reverse().map((r) => (
                  <tr key={r.id} className={current?.id === r.id ? 'sel' : ''}>
                    <td>{r.at}</td>
                    <td>{r.inputs.criteria.name}</td>
                    <td>{r.inputs.evaluator}</td>
                    <td>
                      {r.results.summary.agreements}/{r.results.summary.withExpected}
                    </td>
                    <td>{r.results.summary.positionalBias}</td>
                    <td className="actions">
                      <button className="link" onClick={() => setViewing(r.id)}>View</button>
                      <button className="link" onClick={() => { setWs(() => structuredClone(r.inputs)); setViewing(null); }}>Restore inputs</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button className="link" onClick={() => { setRounds([]); setViewing(null); }}>Clear history</button>
          </section>
        )}

        <BulkPanel mode="direct" criteria={ws.criteria} criteriaValid={critErrors.length === 0} evaluator={ws.evaluator} />
      </main>
    </div>
  );
}

function DirectResultView({ row }: { row: DirectResults['rows'][number] }) {
  return (
    <div className="result">
      <div className="result-head">
        <span>Judge:</span> <Badge kind="neutral">{row.judgment}</Badge>
        {row.agreement === true && <Badge kind="ok">matches expected</Badge>}
        {row.agreement === false && <Badge kind="bad">expected {row.expected}</Badge>}
        {row.positionalBias ? (
          <Badge kind="warn" title="The judgment changed when options were presented in reverse order.">
            positional bias: {row.reorderedJudgment} when reordered
          </Badge>
        ) : (
          <Badge kind="ok" title="Same judgment with options reversed.">stable under reordering</Badge>
        )}
      </div>
      <p className="explanation">{row.explanation}</p>
      <ScoreBars scores={row.scores} highlight={row.judgment} />
    </div>
  );
}
