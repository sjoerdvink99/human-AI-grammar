// Process 2: pairwise comparison workspace (+ process 4 bulk panel).
import { useState } from 'react';
import type { PairwiseResults, RunEvent } from '../shared/types.ts';
import { allPairs, validatePairwiseCriteria } from '../shared/tools.ts';
import { streamRun } from './api.ts';
import { Badge, ContextEditor, EvaluatorSelect, PAIRWISE_STEPS, ProgressSteps, Summary, type StepStatus } from './components.tsx';
import { usePersistent, type PairwiseRound, type PairwiseWorkspace } from './state.ts';
import { BulkPanel } from './Bulk.tsx';

const MAX_RESPONSES = 6;

export function PairwiseMode({ ws, setWs }: { ws: PairwiseWorkspace; setWs: (f: (w: PairwiseWorkspace) => PairwiseWorkspace) => void }) {
  const [rounds, setRounds] = usePersistent<PairwiseRound[]>('systemx.pairwise.rounds', []);
  const [viewing, setViewing] = useState<number | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<StepStatus>({});

  const current = viewing != null ? rounds.find((r) => r.id === viewing) : rounds[rounds.length - 1];
  const results = current?.results;
  const stale = current && viewing == null && JSON.stringify(current.inputs) !== JSON.stringify(ws);
  const showResults = results && !running && (viewing != null || !stale);
  const n = ws.responses.length;
  const critErrors = validatePairwiseCriteria(ws.criteria);
  const respErrors = ws.responses.some((r) => !r.trim()) ? ['Every response needs text.'] : [];
  const update = (patch: Partial<PairwiseWorkspace>) => setWs((w) => ({ ...w, ...patch }));
  const responsesShown = viewing != null && current ? current.inputs.responses : ws.responses;

  async function run() {
    setError(null);
    setRunning(true);
    setStatus({});
    setViewing(null);
    const inputs = structuredClone(ws);
    try {
      const value = await streamRun<PairwiseResults>('/api/pairwise/run', inputs, (e: RunEvent) => {
        if (e.type === 'step') setStatus((s) => ({ ...s, [e.step]: { status: e.status, count: s[e.step]?.count ?? 0 } }));
        if (e.type === 'item') setStatus((s) => ({ ...s, [e.step]: { status: 'start', count: (s[e.step]?.count ?? 0) + 1 } }));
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
            <input value={ws.criteria.name} placeholder="e.g. Helpfulness" onChange={(e) => update({ criteria: { ...ws.criteria, name: e.target.value } })} />
          </label>
          <label className="field">
            <span className="field-label">Description (what makes one response better)</span>
            <textarea rows={4} value={ws.criteria.description} placeholder="e.g. Which response answers the question more helpfully?" onChange={(e) => update({ criteria: { ...ws.criteria, description: e.target.value } })} />
          </label>
        </div>
        <ContextEditor value={ws.context} onChange={(context) => update({ context })} />
        <div className="panel-section">
          <EvaluatorSelect value={ws.evaluator} onChange={(evaluator) => update({ evaluator })} disabled={running} />
          <p className="hint">{allPairs(n).length} pairs × 2 orders will be judged.</p>
        </div>
      </aside>

      <main className="main">
        <div className="toolbar">
          <h2>Responses</h2>
          <div className="spacer" />
          {[...critErrors, ...respErrors].length > 0 && <span className="warn-text">{[...critErrors, ...respErrors][0]}</span>}
          <button className="primary" disabled={running || critErrors.length > 0 || respErrors.length > 0} onClick={run}>
            {running ? 'Comparing…' : rounds.length ? 'Compare again' : 'Compare'}
          </button>
        </div>
        {running && <ProgressSteps steps={PAIRWISE_STEPS} status={status} total={allPairs(n).length} />}
        {error && (
          <div className="error">
            {error} <button className="link" onClick={run}>Retry</button>
          </div>
        )}
        {stale && !running && <div className="note">Inputs changed since the last round. Compare again to refresh results.</div>}
        {viewing != null && (
          <div className="note">
            Viewing round from {current?.at}. <button className="link" onClick={() => setViewing(null)}>Back to latest</button>
          </div>
        )}

        {responsesShown.map((resp, i) => {
          const row = showResults ? results!.rows[i] : undefined;
          return (
            <div key={i} className="card">
              <div className="card-head">
                <b>Response {i + 1}</b>
                {row && (
                  <>
                    <Badge kind="neutral">rank {row.rank}</Badge>
                    <span className="muted">{row.wins} wins</span>
                    {row.agreement === true && <Badge kind="ok">matches expected</Badge>}
                    {row.agreement === false && <Badge kind="bad">expected rank {row.expectedRank}</Badge>}
                  </>
                )}
                <div className="spacer" />
                <button
                  className="icon"
                  title="Remove response"
                  disabled={n <= 2 || viewing != null}
                  onClick={() => update({ responses: ws.responses.filter((_, j) => j !== i), expectedRanks: ws.expectedRanks.filter((_, j) => j !== i) })}
                >
                  ×
                </button>
              </div>
              <textarea rows={4} value={resp} readOnly={viewing != null} onChange={(e) => update({ responses: ws.responses.map((r, j) => (j === i ? e.target.value : r)) })} />
              <div className="assign">
                <span className="field-label">Expected rank:</span>
                {Array.from({ length: n }, (_, k) => k + 1).map((rank) => (
                  <button
                    key={rank}
                    className={'chip' + (ws.expectedRanks[i] === rank ? ' on' : '')}
                    onClick={() => update({ expectedRanks: ws.expectedRanks.map((e, j) => (j === i ? (e === rank ? null : rank) : e)) })}
                  >
                    {rank}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
        {n < MAX_RESPONSES && (
          <button className="link" onClick={() => update({ responses: [...ws.responses, ''], expectedRanks: [...ws.expectedRanks, null] })}>
            + Add response
          </button>
        )}

        {showResults && (
          <section className="section">
            <h2>Results</h2>
            <Summary s={results!.summary} label="pairs" />
            <table className="table">
              <thead>
                <tr>
                  <th>Response</th>
                  <th>Wins</th>
                  <th>Rank</th>
                  <th>Expected rank</th>
                  <th>Agreement</th>
                </tr>
              </thead>
              <tbody>
                {[...results!.rows].sort((a, b) => a.rank - b.rank).map((r) => (
                  <tr key={r.responseIndex}>
                    <td>Response {r.responseIndex + 1}</td>
                    <td>{r.wins}</td>
                    <td>{r.rank}</td>
                    <td>{r.expectedRank ?? '—'}</td>
                    <td>{r.agreement == null ? '—' : r.agreement ? '✓' : '✗'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <h3>Pairs</h3>
            <table className="table">
              <thead>
                <tr>
                  <th>Pair</th>
                  <th>Winner</th>
                  <th>Winner (swapped)</th>
                  <th>Positional bias</th>
                  <th>Explanation</th>
                </tr>
              </thead>
              <tbody>
                {results!.pairs.map((p, k) => (
                  <tr key={k}>
                    <td>
                      {p.pair[0] + 1} vs {p.pair[1] + 1}
                    </td>
                    <td>Response {p.winner + 1} <span className="muted">({Math.max(p.scores.A, p.scores.B).toFixed(2)})</span></td>
                    <td>Response {p.reversedWinner + 1}</td>
                    <td>{p.positionalBias ? <Badge kind="warn">yes</Badge> : 'no'}</td>
                    <td className="expl">{p.explanation}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        {rounds.length > 0 && (
          <section className="section">
            <h2>Rounds</h2>
            <table className="table rounds">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Criteria</th>
                  <th>Judge</th>
                  <th>Rank agreement</th>
                  <th>Biased pairs</th>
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

        <BulkPanel mode="pairwise" criteria={ws.criteria} criteriaValid={critErrors.length === 0} evaluator={ws.evaluator} />
      </main>
    </div>
  );
}
