import { useState } from 'react';
import { useApp } from '../App';
import { api } from '../api';
import { DatasetPanel } from '../panels/DatasetPanel';
import { CriteriaPanel } from '../panels/CriteriaPanel';
import { PromptsPanel } from '../panels/PromptsPanel';
import { RunResults } from '../components/Results';

/** Process 1 (Compare and refine prompts) with processes 2–8 around it. */
export function WorkspaceView() {
  const { ws, editable, update, flush, refresh, setError } = useApp();
  const rounds = ws.runs.filter((r) => r.source === 'generated');
  const [viewId, setViewId] = useState<string | null>(null);
  const current = rounds.find((r) => r.id === viewId) ?? rounds[rounds.length - 1];
  const running = rounds.some((r) => r.status === 'running');

  const run = async () => {
    try {
      await flush();
      const r = await api.startRun();
      setViewId(r.id);
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <div className="workspace">
      <div className="sidebar">
        <section className="card">
          <h3>Task</h3>
          <textarea rows={3} placeholder="Describe the overall task the prompts should accomplish…" value={editable.task} onChange={(e) => update({ task: e.target.value })} />
        </section>
        <DatasetPanel />
        <CriteriaPanel />
      </div>
      <div className="main-col">
        <PromptsPanel onRun={run} running={running} hasRuns={rounds.length > 0} />
        {rounds.length > 0 && (
          <div className="rounds">
            <span className="small muted">Rounds:</span>
            {rounds.map((r, i) => (
              <button key={r.id} className={`chip${r.id === current?.id ? ' active' : ''}`} onClick={() => setViewId(r.id)}>
                {i + 1} · {new Date(r.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                {r.status === 'running' ? ' …' : r.status === 'error' ? ' ⚠' : ''}
              </button>
            ))}
          </div>
        )}
        {current ? (
          <>
            {current.id !== rounds[rounds.length - 1]?.id && (
              <div className="small muted">Viewing an earlier round. Prompts used: {current.promptTemplates.map((t) => t.name).join(' vs ')}.</div>
            )}
            <RunResults key={current.id} run={current} labels={{ A: current.promptTemplates[0].name, B: current.promptTemplates[1].name }} />
          </>
        ) : (
          <div className="empty">
            <h3>Get started</h3>
            <ol>
              <li>Describe the task and upload a dataset (or load the example).</li>
              <li>Pick inputs manually or press “Sample diverse”.</li>
              <li>Define criteria — write them, or adapt them from the dictionary — and let the reviewer check them.</li>
              <li>Write two prompts and press “Generate & evaluate”.</li>
            </ol>
          </div>
        )}
      </div>
    </div>
  );
}
