// Process 1 (goal -> task -> task_schema -> schema_check -> candidate_flow) and
// process 5 (human modify task -> model decompose -> candidate_subtasks).
import { useEffect, useState } from 'react';
import { api } from '../api';
import { currentTask, step, useStore } from '../store';
import { evaluateSchema, subtasksOf } from '../../shared/tool1';
import { info } from '../api';
import { Busy } from './ui';

/** goal_1 text with the attached datasets' columns (the form makes them part of the goal). */
function goalText(goal: string, names: string[]) {
  const ds = info(useStore.getState().datasets.filter((d) => names.includes(d.name)));
  if (!ds.length) return goal;
  return `${goal}\n\nAvailable datasets:\n${ds.map((d) => `- ${d.name}: columns ${d.columns.join(', ')}; e.g. ${JSON.stringify(d.sample[0])}`).join('\n')}`;
}

/** Runs the model/tool chain of process 1 up to the human select step. */
export async function runGoalPipeline() {
  const s = useStore.getState();
  const goal = goalText(s.goal, s.goalDatasets);
  s.set({ taskVersions: [], taskSchema: null, schemaCheck: null, candidateFlow: null, acceptedNodes: [], candidateSubtasks: [] });
  // [model expand]~ goal -> task
  const task = await step('p1', 'Expanding goal into a task…', () => api.expand(goal));
  if (!task) return;
  useStore.getState().addTaskVersion(task, 'expand');
  // [model translate]~ task -> task_schema
  const schema = await step('p1', 'Translating task into a schema…', () => api.schema(task));
  if (!schema) return;
  // [tool_1 evaluate] task_schema -> schema_check
  const check = evaluateSchema(schema, info(useStore.getState().datasets));
  useStore.getState().set({ taskSchema: schema, schemaCheck: check });
  // [model decompose]~ task + task_schema + schema_check -> candidate_flow + subtasks
  const flow = await step('p1', 'Decomposing into a candidate dataflow…', () => api.decompose(task, schema, check));
  if (!flow) return;
  useStore.getState().set({ candidateFlow: flow, acceptedNodes: flow.nodes.map((n) => n.id) });
}

export function GoalPanel() {
  const { goal, goalDatasets, datasets, set } = useStore();
  const busy = useStore((s) => s.busy.p1);
  useEffect(() => {
    if (goalDatasets.length === 0 && datasets.length) set({ goalDatasets: datasets.map((d) => d.name) });
  }, [datasets.length]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <section className="panel">
      <h3>Goal</h3>
      <textarea
        rows={3}
        value={goal}
        placeholder="e.g. Which product category had the largest revenue growth from 2023 to 2024, per region?"
        onChange={(e) => set({ goal: e.target.value })}
      />
      <div className="row wrap">
        <span className="muted small">Use datasets:</span>
        {datasets.map((d) => (
          <label key={d.name} className="small">
            <input
              type="checkbox"
              checked={goalDatasets.includes(d.name)}
              onChange={(e) => set({ goalDatasets: e.target.checked ? [...goalDatasets, d.name] : goalDatasets.filter((n) => n !== d.name) })}
            />
            {d.name}
          </label>
        ))}
      </div>
      <div className="row">
        <button className="primary" disabled={!goal.trim() || !!busy} onClick={runGoalPipeline}>
          Build dataflow from goal
        </button>
      </div>
      <Busy k="p1" />
    </section>
  );
}

export function TaskPanel() {
  const s = useStore();
  const task = currentTask(s);
  const [draft, setDraft] = useState(task);
  const [showVersions, setShowVersions] = useState(false);
  useEffect(() => setDraft(task), [task]);
  if (!s.taskVersions.length) return null;
  const dirty = draft.trim() !== task.trim();

  // Process 5: [human modify] task_1 -> task_2, then [model decompose]~ -> candidate_subtasks
  const redecompose = async () => {
    s.addTaskVersion(draft, 'edit');
    const flow = useStore.getState().dataflow;
    if (!flow) return;
    const subs = await step('p5', 'Decomposing revised task…', () => api.redecompose(flow, draft, useStore.getState().datasets));
    if (subs) useStore.getState().set({ candidateSubtasks: subs });
  };

  return (
    <section className="panel">
      <h3>
        Task <span className="muted small">v{s.taskVersions.length} · {s.taskVersions.at(-1)!.source}</span>
        <button className="link small" onClick={() => setShowVersions(!showVersions)}>{showVersions ? 'hide' : 'versions'}</button>
      </h3>
      {showVersions && (
        <ol className="versions">
          {s.taskVersions.map((v, i) => (
            <li key={i}><span className="muted small">v{i + 1} · {v.source}</span><div className="small">{v.text}</div></li>
          ))}
        </ol>
      )}
      <textarea rows={6} value={draft} onChange={(e) => setDraft(e.target.value)} />
      {s.dataflow && (
        <div className="row">
          <button disabled={!dirty || !!s.busy.p5} onClick={redecompose} title="Save the revised task and propose a new decomposition">
            Re-decompose revised task
          </button>
          {dirty && <button className="link" onClick={() => setDraft(task)}>discard edit</button>}
        </div>
      )}
      <Busy k="p5" />
      {s.candidateSubtasks.length > 0 && s.dataflow && <CandidateSubtasks />}
      {s.taskSchema && <SchemaView />}
    </section>
  );
}

function CandidateSubtasks() {
  const s = useStore();
  const current = subtasksOf(s.dataflow!).map((n) => n.subtask);
  return (
    <div className="compare">
      <div className="row between">
        <strong className="small">Proposed decomposition of the revised task</strong>
        <button className="link small" onClick={() => s.set({ candidateSubtasks: [] })}>dismiss</button>
      </div>
      <div className="cols2">
        <div>
          <div className="muted small">Current subtasks</div>
          <ol className="small">{current.map((c, i) => <li key={i}>{c}</li>)}</ol>
        </div>
        <div>
          <div className="muted small">Proposed subtasks</div>
          <ol className="small">
            {s.candidateSubtasks.map((c, i) => (
              <li key={i} className={current.includes(c) ? 'muted' : 'new'}>
                {c}{' '}
                {!current.includes(c) && (
                  <button className="link small" title="Copy into the 'Suggest next step' request" onClick={() => window.dispatchEvent(new CustomEvent('suggest-request', { detail: c }))}>
                    → suggest
                  </button>
                )}
              </li>
            ))}
          </ol>
        </div>
      </div>
    </div>
  );
}

function SchemaView() {
  const { taskSchema: sc, schemaCheck: ck } = useStore();
  const [open, setOpen] = useState(false);
  if (!sc) return null;
  return (
    <div className="schema">
      <div className="row between">
        <button className="link small" onClick={() => setOpen(!open)}>{open ? '▾' : '▸'} Task schema</button>
        {ck && <span className={`verdict ${ck.verdict}`}>schema check: {ck.verdict}</span>}
      </div>
      {ck && ck.issues.length > 0 && <ul className="issues small">{ck.issues.map((i) => <li key={i}>{i}</li>)}</ul>}
      {open && (
        <dl className="small">
          <dt>Inputs</dt>
          <dd>{sc.inputs.map((i) => <div key={i.dataset}><code>{i.dataset}</code>: {i.columns.join(', ')}</div>)}</dd>
          <dt>Output</dt>
          <dd>{sc.output.description}<div className="muted">columns: {sc.output.columns.join(', ')}</div></dd>
          <dt>Operations</dt>
          <dd><ol>{sc.operations.map((o, i) => <li key={i}>{o}</li>)}</ol></dd>
          {sc.constraints.length > 0 && (<><dt>Constraints</dt><dd><ul>{sc.constraints.map((o, i) => <li key={i}>{o}</li>)}</ul></dd></>)}
        </dl>
      )}
    </div>
  );
}
