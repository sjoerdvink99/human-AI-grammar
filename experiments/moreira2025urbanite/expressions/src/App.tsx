import { useEffect, useMemo } from 'react';
import { useStore } from './store';
import { composeAccepted } from '../shared/tool1';
import { DatasetBar, loadSamples } from './components/ui';
import { GoalPanel, TaskPanel } from './components/TaskPanel';
import { SubtaskList } from './components/SubtaskList';
import { SuggestPanel } from './components/SuggestPanel';
import { HistoryPanel } from './components/HistoryPanel';
import { NodeInspector, selectNode } from './components/NodeInspector';
import { FlowCanvas } from './components/FlowCanvas';
import { ManualMode } from './components/ManualMode';

export default function App() {
  const mode = useStore((s) => s.mode);
  const set = useStore((s) => s.set);
  const datasets = useStore((s) => s.datasets);
  useEffect(() => {
    if (!datasets.length) loadSamples().then((d) => useStore.getState().datasets.length || set({ datasets: d }));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="app">
      <header>
        <strong className="brand">System X</strong>
        <nav className="seg">
          <button className={mode === 'assisted' ? 'on' : ''} onClick={() => set({ mode: 'assisted' })}>Goal → dataflow</button>
          <button className={mode === 'manual' ? 'on' : ''} onClick={() => set({ mode: 'manual' })}>Manual build → description</button>
        </nav>
        <DatasetBar />
        {mode === 'assisted' && (
          <button className="link small" onClick={() => confirm('Clear goal, task, dataflow and history?') && useStore.getState().reset()}>new session</button>
        )}
      </header>
      {mode === 'assisted' ? <Assisted /> : <ManualMode />}
    </div>
  );
}

function Assisted() {
  const s = useStore();
  const reviewing = !!s.candidateFlow;
  const accepted = useMemo(() => new Set(s.acceptedNodes), [s.acceptedNodes]);

  // Process 1: [human select] accepted_nodes on candidate_flow, then [tool_1 compose] -> dataflow_1
  const toggle = (id: string) => {
    const cur = useStore.getState().acceptedNodes;
    useStore.getState().set({ acceptedNodes: cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id] });
  };
  const compose = () => {
    const flow = composeAccepted(s.candidateFlow!, accepted);
    s.commitDataflow(flow, 'Composed dataflow from accepted nodes');
    s.set({ candidateFlow: null, acceptedNodes: [], selectedNodeId: null, results: {} });
  };

  return (
    <div className="layout">
      <aside className="left">
        <GoalPanel />
        <TaskPanel />
        {!reviewing && <SubtaskList />}
        {!reviewing && <SuggestPanel />}
        {!reviewing && <HistoryPanel />}
      </aside>
      <main className="center">
        {reviewing ? (
          <>
            <div className="banner">
              <span>Review the proposed dataflow: untick nodes you don't want. Removed steps are bypassed.</span>
              <span>
                <button className="link" onClick={() => s.set({ candidateFlow: null, acceptedNodes: [] })}>discard</button>
                <button className="primary" disabled={!s.candidateFlow!.nodes.some((n) => n.kind === 'transform' && accepted.has(n.id))} onClick={compose}>
                  Compose dataflow ({s.candidateFlow!.nodes.filter((n) => n.kind === 'transform' && accepted.has(n.id)).length} steps)
                </button>
              </span>
            </div>
            <FlowCanvas flow={s.candidateFlow!} accepted={accepted} onToggle={toggle} />
          </>
        ) : s.dataflow ? (
          <FlowCanvas
            flow={s.dataflow}
            selectedId={s.selectedNodeId}
            results={s.results}
            onSelect={(id) => selectNode(id)}
            onMove={(id, position) => s.set({ dataflow: { ...s.dataflow!, nodes: s.dataflow!.nodes.map((n) => (n.id === id ? { ...n, position } : n)) } })}
          />
        ) : (
          <div className="empty muted">
            <div>
              <p>Write a goal and choose datasets, then <strong>Build dataflow from goal</strong>.</p>
              <p className="small">The goal is expanded into a task, turned into a schema, checked against your data and decomposed into a dataflow you can review.</p>
            </div>
          </div>
        )}
      </main>
      <aside className="right">
        {!reviewing && <NodeInspector />}
        {reviewing && <CandidateSubtaskList accepted={accepted} toggle={toggle} />}
      </aside>
    </div>
  );
}

function CandidateSubtaskList({ accepted, toggle }: { accepted: Set<string>; toggle: (id: string) => void }) {
  const flow = useStore((s) => s.candidateFlow)!;
  return (
    <div className="inspector">
      <h2>Proposed subtasks</h2>
      <ol className="subtasks">
        {flow.nodes.map((n) => (
          <li key={n.id} className={accepted.has(n.id) ? '' : 'rejected'}>
            <label className="row top">
              <input type="checkbox" checked={accepted.has(n.id)} onChange={() => toggle(n.id)} />
              <span><strong>{n.kind === 'source' ? `▤ ${n.dataset}` : n.title}</strong><div className="small">{n.subtask}</div></span>
            </label>
          </li>
        ))}
      </ol>
    </div>
  );
}
