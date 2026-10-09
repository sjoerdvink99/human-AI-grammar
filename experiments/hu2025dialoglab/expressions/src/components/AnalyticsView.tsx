// Process 6: transcript + saved_runs* -> [human select] -> selected_runs* -> [tool_4 extract] events* -> [tool_4 evaluate] metrics -> [tool_4 translate] dashboard
// Process 7: selected_runs* + metrics + analysis_question -> [model generate] -> analysis_answer
import { useEffect, useState } from 'react';
import type { Metrics, RunEvent, RunSummary } from '../../shared/types.ts';
import { api } from '../api.ts';
import Dashboard from './Dashboard.tsx';

export default function AnalyticsView({ currentRunId }: { currentRunId: string | null }) {
  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [data, setData] = useState<{ events: RunEvent[]; metrics: Metrics; snippetTitles: Record<string, string> } | null>(null);
  const [question, setQuestion] = useState('');
  const [qa, setQa] = useState<{ q: string; a: string; runs: number }[]>([]);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState('');
  const [showEvents, setShowEvents] = useState(false);

  const refresh = () =>
    api<RunSummary[]>('/runs').then((rs) => {
      setRuns(rs);
      setSelected((sel) => (sel.length ? sel.filter((id) => rs.some((r) => r.id === id)) : currentRunId && rs.some((r) => r.id === currentRunId) ? [currentRunId] : []));
    });
  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!selected.length) return setData(null);
    api<{ events: RunEvent[]; metrics: Metrics; snippetTitles: Record<string, string> }>('/analytics', { body: { runIds: selected } }).then(setData);
  }, [selected]);

  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  const ask = async () => {
    if (!question.trim() || !selected.length) return;
    setAsking(true);
    setError('');
    try {
      const r = await api<{ answer: string }>('/analytics/ask', { body: { runIds: selected, question } });
      setQa((h) => [{ q: question, a: r.answer, runs: selected.length }, ...h]);
      setQuestion('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setAsking(false);
    }
  };

  const remove = async (id: string) => {
    if (!confirm('Delete this saved run?')) return;
    await api(`/runs/${id}`, { method: 'DELETE' });
    refresh();
  };

  return (
    <div className="analytics">
      <div className="panel runs-panel">
        <h3>
          Saved runs <button className="small" onClick={refresh}>↻</button>
        </h3>
        <div className="row">
          <button className="small" onClick={() => setSelected(runs.map((r) => r.id))}>All</button>
          <button className="small" onClick={() => setSelected(runs.filter((r) => r.mode === 'live').map((r) => r.id))}>Live only</button>
          <button className="small" onClick={() => setSelected([])}>None</button>
        </div>
        {runs.length === 0 && <p className="hint">No runs yet.</p>}
        <ul className="runlist">
          {runs.map((r) => (
            <li key={r.id} className={selected.includes(r.id) ? 'on' : ''}>
              <label>
                <input type="checkbox" checked={selected.includes(r.id)} onChange={() => toggle(r.id)} />
                <span>
                  <b>{r.designName}</b> {r.id === currentRunId && <span className="tag">current</span>}
                  {r.mode === 'test' && <span className="tag">test</span>}
                  <br />
                  <small className="muted">
                    {new Date(r.startedAt).toLocaleString()} · {r.turns} turns · {r.status}
                  </small>
                </span>
              </label>
              <button className="small link" onClick={() => remove(r.id)} title="Delete">
                ✕
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="analytics-main">
        <div className="panel">
          <h3>Dashboard {selected.length > 0 && <small className="muted">· {selected.length} run(s)</small>}</h3>
          {data ? <Dashboard metrics={data.metrics} snippetTitles={data.snippetTitles} /> : <p className="hint">Select one or more runs.</p>}
          {data && (
            <>
              <button className="link" onClick={() => setShowEvents(!showEvents)}>
                {showEvents ? 'Hide' : 'Show'} extracted events ({data.events.length})
              </button>
              {showEvents && (
                <table className="table events">
                  <thead>
                    <tr>
                      <th>Run</th>
                      <th>#</th>
                      <th>Type</th>
                      <th>Speaker</th>
                      <th>Words</th>
                      <th>Gap</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.events.map((e) => (
                      <tr key={`${e.runId}-${e.index}`}>
                        <td>{e.runId}</td>
                        <td>{e.index + 1}</td>
                        <td>{e.type}</td>
                        <td>{e.speakerName}</td>
                        <td>{e.words}</td>
                        <td>{(e.gapMs / 1000).toFixed(1)}s</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </>
          )}
        </div>
        <div className="panel">
          <h3>Ask about the selected runs</h3>
          <form
            className="human-input"
            onSubmit={(e) => {
              e.preventDefault();
              ask();
            }}
          >
            <input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="e.g. When did the human disengage, and what brought them back?" />
            <button className="primary" disabled={asking || !selected.length || !question.trim()}>
              {asking ? 'Thinking…' : 'Ask'}
            </button>
          </form>
          {error && <div className="status err">{error}</div>}
          {qa.map((x, i) => (
            <div key={i} className="qa">
              <div className="q">
                Q: {x.q} <small className="muted">({x.runs} run(s))</small>
              </div>
              <div className="a">{x.a}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
