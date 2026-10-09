// subtasks (instruction language)*: process 3 [human select] and process 6 [human modify] + [model compose]~.
import { useEffect, useState } from 'react';
import { api } from '../api';
import { currentTask, step, useStore } from '../store';
import { subtasksOf } from '../../shared/tool1';
import { Busy } from './ui';
import { selectNode } from './NodeInspector';

export function SubtaskList() {
  const s = useStore();
  const nodes = s.dataflow ? subtasksOf(s.dataflow) : [];
  const [editing, setEditing] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  useEffect(() => { if (!editing) setDrafts({}); }, [editing]);
  if (!s.dataflow) return null;

  // Process 6: subtasks_1 -> subtasks_2 (human), then task_2 + subtasks_2 -> task_3 (model compose)
  const commit = async () => {
    const flow = useStore.getState().dataflow!;
    const next = { ...flow, nodes: flow.nodes.map((n) => (drafts[n.id] !== undefined ? { ...n, subtask: drafts[n.id] } : n)) };
    useStore.getState().commitDataflow(next, 'Edited subtasks');
    setEditing(false);
    const task = currentTask(useStore.getState());
    const composed = await step('p6', 'Updating task from subtasks…', () => api.composeTask(task, subtasksOf(next).map((n) => n.subtask)));
    if (composed) useStore.getState().addTaskVersion(composed, 'compose');
  };

  return (
    <section className="panel">
      <h3>
        Subtasks
        {!editing ? (
          <button className="link small" onClick={() => setEditing(true)}>edit list</button>
        ) : (
          <span>
            <button className="small primary" disabled={!Object.keys(drafts).length} onClick={commit}>Save & update task</button>
            <button className="link small" onClick={() => setEditing(false)}>cancel</button>
          </span>
        )}
      </h3>
      <ol className="subtasks">
        {nodes.map((n) => (
          <li key={n.id} className={n.id === s.selectedNodeId ? 'sel' : ''}>
            {editing ? (
              <textarea rows={2} value={drafts[n.id] ?? n.subtask} onChange={(e) => setDrafts({ ...drafts, [n.id]: e.target.value })} />
            ) : (
              <button className="subtask" onClick={() => selectNode(n.id)}>
                <strong>{n.title}</strong> {!n.code && <span className="b">no code</span>}
                <div className="small">{n.subtask}</div>
              </button>
            )}
          </li>
        ))}
      </ol>
      <Busy k="p6" />
    </section>
  );
}
