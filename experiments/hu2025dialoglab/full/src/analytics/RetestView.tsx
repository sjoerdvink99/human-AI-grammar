// Process 8: Revise and retest.
// [tool_2 execute] conversation_design → test_transcript; [tool_4 evaluate] → review_metrics;
// [tool_4 translate] → review_dashboard; [human modify] in the Author tab, then loop.
import { useEffect, useReducer, useState } from 'react';
import { api, httpModel } from '../api';
import type { ConversationDesign, SavedRun } from '../types';
import { Orchestrator, estimateDurationMs } from '../simulation/orchestrator';
import { toSavedRun } from '../simulation/SimulationView';
import { analyzeRun } from './analyze';
import { ComparisonTable, Dashboard } from './Dashboard';

export function RetestView({ design, runs, onRunSaved, onRevise }: { design: ConversationDesign | null; runs: SavedRun[]; onRunSaved: (r: SavedRun) => void; onRevise: () => void }) {
  const [orch, setOrch] = useState<Orchestrator | null>(null);
  const [, force] = useReducer((x: number) => x + 1, 0);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [error, setError] = useState('');
  useEffect(() => (orch ? (orch.onChange(force) as () => void) : undefined), [orch]);

  const retests = runs.filter((r) => r.mode === 'retest' && (!design || r.designId === design.id)).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const active = retests.find((r) => r.id === activeId) ?? retests[retests.length - 1];
  const busy = orch && ['running', 'paused'].includes(orch.status);

  const run = async () => {
    if (!design) return;
    setError('');
    const o = new Orchestrator(design, httpModel, async (text) => estimateDurationMs(text), { mode: 'none' });
    setOrch(o);
    await o.start();
    if (o.status === 'error') setError(o.error);
    if (o.transcript.some((e) => e.kind !== 'system')) {
      const saved = await api.saveRun(toSavedRun(o, 'retest', `Retest of “${design.title}” v${design.version} · ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`));
      onRunSaved(saved);
      setActiveId(saved.id);
    }
    setOrch(null);
  };

  if (!design) return <div className="panel empty">Compile and save a design in the Author tab first.</div>;
  const analyses = retests.map(analyzeRun);
  const shown = active ? analyses.find((a) => a.run.id === active.id) : undefined;

  return (
    <div className="retest">
      <div className="panel">
        <div className="row spread wrap">
          <div>
            <h3>Revise &amp; retest · “{design.title}” v{design.version}</h3>
            <p className="muted small">Runs the saved design headlessly (AI agents only, no speech), computes metrics, and keeps every round so you can compare versions.</p>
          </div>
          <div className="row">
            <button className="primary" onClick={run} disabled={!!busy}>
              {busy ? `Running… ${orch!.transcript.filter((e) => e.kind !== 'system').length} turns` : '▶ Run retest'}
            </button>
            {busy && <button onClick={() => orch!.stop()}>Stop</button>}
            <button onClick={onRevise}>✎ Revise design</button>
          </div>
        </div>
        {busy && orch!.activity.label && <div className="activity">{orch!.activity.label}</div>}
        {error && <div className="error">{error}</div>}
      </div>
      {analyses.length > 1 && (
        <div className="panel">
          <h3>Rounds</h3>
          <ComparisonTable analyses={analyses} />
          <div className="tabs small">
            {retests.map((r, i) => (
              <button key={r.id} className={active?.id === r.id ? 'on' : ''} onClick={() => setActiveId(r.id)}>
                Round {i + 1} (v{r.designVersion})
              </button>
            ))}
          </div>
        </div>
      )}
      {shown ? <Dashboard a={shown} /> : <div className="panel empty">No retests yet for this design.</div>}
    </div>
  );
}
