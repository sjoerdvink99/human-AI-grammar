// r7 run tree. Selection r15/r18 (focus), r23* (checkboxes), commands r16 → status r17,
// "Branch" starts process 4, "Create comparison set" is process 6.
import { useState } from 'react';
import { JOB_COMMANDS, type JobState } from '../../shared/types.ts';
import { useStore } from '../store.ts';
import { flattenTree } from '../tools/tool1.ts';
import { STATUS_COLOR } from './WorkflowView.tsx';

function aggregate(states: (JobState | undefined)[]) {
  const st = states.filter(Boolean) as JobState[];
  const count = (k: string) => st.filter((s) => s.status === k).length;
  const progress = st.length ? st.reduce((a, s) => a + s.progress, 0) / st.length : 0;
  const status = count('running') ? 'running' : count('queued') ? 'queued' : count('paused') ? 'paused' : count('failed') ? 'failed' : count('done') ? 'done' : 'cancelled';
  return { status, progress, done: count('done'), total: st.length };
}

export function RunTreePanel() {
  const s = useStore();
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [setName, setSetName] = useState('');
  const rows = flattenTree(s.tree);
  const focused = s.focusedNode;
  const focusedLabel = focused
    ? s.tree.scenarios[focused]?.spec.name ?? s.pendingBranches[focused]?.spec.name ?? (s.jobs[focused] ? `run ${s.jobs[focused].member} of ${s.tree.scenarios[s.jobs[focused].scenarioId]?.spec.name ?? 'branch'}` : focused)
    : null;

  return (
    <section className="panel tree">
      <h2>Run tree <span className="muted">v{s.tree.version}</span></h2>
      {rows.length === 0 && <p className="hint">Draw a water source on the terrain and press “Run ensemble”.</p>}
      <ul className="tree-list">
        {rows.map(({ id, depth }) => {
          const node = s.tree.scenarios[id];
          const agg = aggregate(node.runIds.map((r) => s.jobStates[r]));
          const open = expanded[id];
          return (
            <li key={id}>
              <div className={`node ${focused === id ? 'focused' : ''}`} style={{ paddingLeft: 6 + depth * 16 }} onClick={() => s.set({ focusedNode: id })}>
                {depth > 0 && <span className="branch-mark">└</span>}
                <input type="checkbox" checked={s.checkedNodes.includes(id)} onClick={(e) => e.stopPropagation()} onChange={() => s.toggleChecked(id)} title="Add to comparison" />
                <button
                  className="twisty"
                  onClick={(e) => {
                    e.stopPropagation();
                    setExpanded({ ...expanded, [id]: !open });
                  }}
                >
                  {open ? '▾' : '▸'}
                </button>
                <span className="node-name">{node.spec.name}</span>
                <span className="badge" style={{ background: STATUS_COLOR[agg.status] }}>
                  {agg.status} {agg.done}/{agg.total}
                </span>
                <span className="bar">
                  <i style={{ width: `${agg.progress * 100}%` }} />
                </span>
              </div>
              {open && (
                <ul>
                  {node.runIds.map((rid) => {
                    const st = s.jobStates[rid];
                    return (
                      <li key={rid}>
                        <div className={`node run ${focused === rid ? 'focused' : ''}`} style={{ paddingLeft: 30 + depth * 16 }} onClick={() => s.set({ focusedNode: rid })}>
                          <input type="checkbox" checked={s.checkedNodes.includes(rid)} onClick={(e) => e.stopPropagation()} onChange={() => s.toggleChecked(rid)} />
                          <span className="node-name">{s.jobs[rid]?.member === 0 ? 'control run' : `member ${s.jobs[rid]?.member}`}</span>
                          <span className="badge" style={{ background: STATUS_COLOR[st?.status ?? 'queued'] }}>
                            {st?.status ?? '?'}
                          </span>
                          <span className="bar">
                            <i style={{ width: `${(st?.progress ?? 0) * 100}%` }} />
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </li>
          );
        })}
      </ul>

      {Object.entries(s.pendingBranches).length > 0 && (
        <div className="pending">
          <h3>Branches running</h3>
          {Object.entries(s.pendingBranches).map(([sid, pb]) => {
            const agg = aggregate(pb.jobIds.map((r) => s.jobStates[r]));
            return (
              <div key={sid} className={`node ${focused === sid ? 'focused' : ''}`} onClick={() => s.set({ focusedNode: sid })}>
                <span className="node-name">{pb.spec.name}</span>
                <span className="badge" style={{ background: STATUS_COLOR[agg.status] }}>
                  {agg.status} {agg.done}/{agg.total}
                </span>
                <span className="bar">
                  <i style={{ width: `${agg.progress * 100}%` }} />
                </span>
              </div>
            );
          })}
        </div>
      )}

      {focused && (
        <div className="actions">
          <h3>Selected: {focusedLabel}</h3>
          <div className="row">
            {JOB_COMMANDS.map((c) => (
              <button key={c} className="small" onClick={() => s.sendCommand(c)}>
                {c}
              </button>
            ))}
            {!s.pendingBranches[focused] && (
              <button className="small accent" onClick={() => s.startBranch(focused)}>
                Branch from here…
              </button>
            )}
          </div>
          {s.lastCommand && (
            <p className="muted small-text">
              {s.lastCommand.command} → {summarize(s.lastCommand.states)}
            </p>
          )}
        </div>
      )}

      <div className="actions">
        <h3>Comparison sets</h3>
        <div className="row">
          <input placeholder="Set name" value={setName} onChange={(e) => setSetName(e.target.value)} />
          <button
            className="small"
            disabled={s.checkedNodes.length === 0}
            onClick={() => {
              s.createComparisonSet(setName);
              setSetName('');
            }}
          >
            Create from {s.checkedNodes.length} checked
          </button>
        </div>
        <ul className="sets">
          {s.comparisonSets.map((cs) => (
            <li key={cs.id} className={cs.id === s.activeSetId ? 'focused' : ''} onClick={() => s.set({ activeSetId: cs.id, tab: 'compare' })}>
              {cs.name} <span className="muted">({cs.scenarioIds.length} scenarios, {cs.runIds.length} runs)</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function summarize(states: JobState[]) {
  const c: Record<string, number> = {};
  states.forEach((s) => (c[s.status] = (c[s.status] ?? 0) + 1));
  return Object.entries(c)
    .map(([k, v]) => `${v} ${k}`)
    .join(', ') || 'no jobs affected';
}
