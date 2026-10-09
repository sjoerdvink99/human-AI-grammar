// Process 8: test-execute a conversation_design, evaluate it, show review_dashboard, and let the human modify the design.
import { useEffect, useState } from 'react';
import type { ConversationDesign, Metrics, Run, RunSummary } from '../../shared/types.ts';
import { api } from '../api.ts';
import Dashboard from './Dashboard.tsx';
import { TurnRow } from './RunView.tsx';

interface Props {
  designs: { id: string; name: string; version: number }[];
  designId: string | null;
  setDesignId: (id: string) => void;
  onDesignSaved: (d: ConversationDesign) => void;
  openInStudio: (d: ConversationDesign) => void;
}

export default function ReviewView({ designs, designId, setDesignId, onDesignSaved, openInStudio }: Props) {
  const [design, setDesign] = useState<ConversationDesign | null>(null);
  const [edit, setEdit] = useState<ConversationDesign | null>(null);
  const [testId, setTestId] = useState<string | null>(null);
  const [review, setReview] = useState<{ run: Run; metrics: Metrics; busy: boolean } | null>(null);
  const [history, setHistory] = useState<RunSummary[]>([]);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');

  const loadHistory = () => api<RunSummary[]>('/runs').then((rs) => setHistory(rs.filter((r) => r.mode === 'test')));

  useEffect(() => {
    if (!designId) return;
    api<ConversationDesign>(`/designs/${designId}`).then((d) => {
      setDesign(d);
      setEdit(d);
    });
    loadHistory();
  }, [designId]);

  // poll the running test
  useEffect(() => {
    if (!testId) return;
    let stop = false;
    const poll = async () => {
      try {
        const r = await api<{ run: Run; metrics: Metrics; busy: boolean }>(`/runs/${testId}/review`);
        if (stop) return;
        setReview(r);
        if (r.busy || r.run.status === 'running') setTimeout(poll, 2000);
        else loadHistory();
      } catch (e) {
        setError((e as Error).message);
      }
    };
    poll();
    return () => {
      stop = true;
    };
  }, [testId]);

  const runTest = async () => {
    if (!designId) return;
    setError('');
    setReview(null);
    const r = await api<{ run: Run }>(`/designs/${designId}/test`, { body: {} });
    setTestId(r.run.id);
  };

  const save = async () => {
    if (!edit) return;
    const d = await api<ConversationDesign>(`/designs/${edit.id}`, { method: 'PUT', body: { name: edit.name, snippets: edit.snippets, agents: edit.agents } });
    setDesign(d);
    setEdit(d);
    onDesignSaved(d);
    setSaved(`Saved as v${d.version}. Run the test again to compare.`);
  };

  const dirty = JSON.stringify(edit?.snippets) !== JSON.stringify(design?.snippets) || JSON.stringify(edit?.agents) !== JSON.stringify(design?.agents);
  const titles = Object.fromEntries(design?.snippets.map((s) => [s.nodeId, s.title]) ?? []);
  const testing = review?.busy || review?.run.status === 'running';

  return (
    <div className="review">
      <div className="studio-head">
        <select value={designId ?? ''} onChange={(e) => setDesignId(e.target.value)}>
          <option value="">— choose a compiled design —</option>
          {designs.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name} (v{d.version})
            </option>
          ))}
        </select>
        <button className="primary" onClick={runTest} disabled={!designId || testing}>
          ▶ Run test conversation
        </button>
        {testing && (
          <span className="muted">
            <span className="spinner" /> agents are talking… ({review?.metrics.totalTurns ?? 0} turns)
          </span>
        )}
        <span className="grow" />
        {design && <button onClick={() => openInStudio(design)}>Open in Design studio</button>}
      </div>
      {error && <div className="status err">{error}</div>}
      {!design ? (
        <div className="panel empty">Choose a compiled design to test it without a human: the agents run through the snippet flow on their own.</div>
      ) : (
        <div className="review-grid">
          <div>
            <div className="panel">
              <h3>Review dashboard {review && <small className="muted">· {review.run.id} (design v{review.run.designVersion})</small>}</h3>
              {review ? <Dashboard metrics={review.metrics} snippetTitles={titles} /> : <p className="hint">Run a test to see metrics.</p>}
            </div>
            {review && (
              <details className="panel" open>
                <summary>
                  <b>Test transcript</b>
                </summary>
                <div className="transcript short">
                  {review.run.transcript.map((t) => (
                    <TurnRow key={t.id} t={t} />
                  ))}
                </div>
              </details>
            )}
            <div className="panel">
              <h3>Earlier test runs</h3>
              <ul className="runlist">
                {history
                  .filter((h) => h.designId === design.id)
                  .map((h) => (
                    <li key={h.id}>
                      <button className="link" onClick={() => setTestId(h.id)}>
                        {new Date(h.startedAt).toLocaleString()} (v{h.designVersion})
                      </button>{' '}
                      · {h.turns} turns · {h.status}
                    </li>
                  ))}
              </ul>
            </div>
          </div>
          {edit && (
            <div className="panel">
              <h3>Modify design <small className="muted">v{design.version}</small></h3>
              {edit.snippets.map((s, i) => (
                <div key={s.nodeId} className="form edit-snippet">
                  <label>
                    Snippet “{s.title}” — turn budget
                    <input
                      type="number"
                      min={1}
                      value={s.maxTurns}
                      onChange={(e) => setEdit({ ...edit, snippets: edit.snippets.map((x, j) => (j === i ? { ...x, maxTurns: Number(e.target.value) } : x)) })}
                    />
                  </label>
                  <label>
                    Conversation prompt
                    <textarea rows={8} value={s.prompt} onChange={(e) => setEdit({ ...edit, snippets: edit.snippets.map((x, j) => (j === i ? { ...x, prompt: e.target.value } : x)) })} />
                  </label>
                </div>
              ))}
              <h4>Agents</h4>
              {edit.agents.map((a, i) => (
                <div key={a.avatarId} className="form edit-snippet">
                  <label>
                    {a.name} — role
                    <input value={a.role} onChange={(e) => setEdit({ ...edit, agents: edit.agents.map((x, j) => (j === i ? { ...x, role: e.target.value } : x)) })} />
                  </label>
                  <label>
                    Persona
                    <textarea rows={2} value={a.persona} onChange={(e) => setEdit({ ...edit, agents: edit.agents.map((x, j) => (j === i ? { ...x, persona: e.target.value } : x)) })} />
                  </label>
                </div>
              ))}
              <div className="row">
                <button className="primary" onClick={save} disabled={!dirty}>
                  Save changes
                </button>
                <button onClick={() => setEdit(design)} disabled={!dirty}>
                  Revert
                </button>
                {saved && <span className="ok">{saved}</span>}
              </div>
              <p className="hint">
                Edits here change the compiled design directly. Prompt edits are overwritten if you recompile from the Design studio.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
