// The selected node: subtask (language) + node_logic (formal) kept in sync in both directions,
// parameters, execution output and explanations. Processes 3, 7, 8, 9, 10, 11.
import { useEffect, useMemo, useState } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { javascript } from '@codemirror/lang-javascript';
import { api } from '../api';
import { step, useStore } from '../store';
import { applyParams, extractParams, parentsOf } from '../../shared/tool1';
import type { InspectionFocus, Params } from '../../shared/types';
import { Busy } from './ui';
import { FocusTabs, OutputView, TableView } from './OutputView';

/** Process 3: [human select] a subtask; [model generate]~ node_logic when the node has none. */
export async function selectNode(id: string | null, regenerate = false) {
  const s = useStore.getState();
  s.set({ selectedNodeId: id });
  const node = s.dataflow?.nodes.find((n) => n.id === id);
  if (!node || node.kind !== 'transform' || (node.code && !regenerate)) return;
  const code = await step(`p3:${id}`, 'Generating code for this subtask…', () => api.generateCode(s.dataflow!, node.id, s.datasets));
  if (code) useStore.getState().updateNode(node.id, { code }, `Generated code for "${node.title}"`);
}

export function NodeInspector() {
  const s = useStore();
  const node = s.dataflow?.nodes.find((n) => n.id === s.selectedNodeId);
  if (!s.dataflow) return <div className="empty muted">Describe a goal on the left to build a dataflow.</div>;
  if (!node) return <div className="empty muted">Select a node in the dataflow or a subtask to inspect it.</div>;
  if (node.kind === 'source') return <SourceInspector id={node.id} />;
  return <TransformInspector key={node.id} id={node.id} />;
}

function SourceInspector({ id }: { id: string }) {
  const s = useStore();
  const node = s.dataflow!.nodes.find((n) => n.id === id)!;
  const ds = s.datasets.find((d) => d.name === node.dataset);
  return (
    <div className="inspector">
      <h2>▤ {node.dataset}</h2>
      {ds ? <TableView table={ds} limit={30} /> : <div className="err">Dataset “{node.dataset}” is not loaded. Upload a file with this name.</div>}
    </div>
  );
}

function TransformInspector({ id }: { id: string }) {
  const s = useStore();
  const node = s.dataflow!.nodes.find((n) => n.id === id)!;
  const busyKeys = ['p3', 'p7', 'p8', 'p9'].map((k) => `${k}:${id}`);
  const anyBusy = busyKeys.some((k) => s.busy[k]);

  const [descDraft, setDescDraft] = useState(node.subtask);
  const [codeDraft, setCodeDraft] = useState(node.code);
  useEffect(() => setDescDraft(node.subtask), [node.subtask]);
  useEffect(() => setCodeDraft(node.code), [node.code]);
  const descDirty = descDraft.trim() !== node.subtask.trim();
  const codeDirty = codeDraft !== node.code;

  // Process 7: [human modify] subtask_1 -> subtask_2; [model modify]~ node_logic_1 -> node_logic_2
  const updateCodeFromDesc = async () => {
    useStore.getState().updateNode(id, { subtask: descDraft }, `Edited description of "${node.title}"`);
    const code = await step(`p7:${id}`, 'Updating code to match the description…', () => api.modifyCode(descDraft, node.code));
    if (code) useStore.getState().updateNode(id, { code }, `Code updated from description`);
  };

  // Process 8: [human modify] node_logic_2 -> node_logic_3; [model translate]~ subtask_2 -> subtask_3
  const updateDescFromCode = async () => {
    const code = codeDraft;
    useStore.getState().updateNode(id, { code }, `Edited code of "${node.title}"`);
    const subtask = await step(`p8:${id}`, 'Updating description to match the code…', () => api.describeCode(node.subtask, code));
    if (subtask) useStore.getState().updateNode(id, { subtask }, `Description updated from code`);
  };

  return (
    <div className="inspector">
      <h2>ƒ {node.title}</h2>
      <div className="muted small">reads from: {parentsOf(s.dataflow!, id).map((p) => p.kind === 'source' ? p.dataset : p.title).join(', ') || '—'}</div>

      <section className="panel">
        <h3>Description <span className="muted small">subtask</span></h3>
        <textarea rows={3} value={descDraft} disabled={anyBusy} onChange={(e) => setDescDraft(e.target.value)} />
        {descDirty && (
          <div className="row">
            <button className="primary" disabled={anyBusy || !node.code} onClick={updateCodeFromDesc} title={!node.code ? 'Generate code first' : ''}>Update code to match</button>
            <button className="link" onClick={() => setDescDraft(node.subtask)}>discard</button>
          </div>
        )}
        <Busy k={`p7:${id}`} />
        <Busy k={`p8:${id}`} />
      </section>

      <section className="panel">
        <h3>
          Code <span className="muted small">node logic</span>
          <button className="link small" disabled={anyBusy} onClick={() => selectNode(id, true)}>{node.code ? 'regenerate' : 'generate'}</button>
        </h3>
        <Busy k={`p3:${id}`} />
        {(node.code || codeDraft) && (
          <CodeMirror value={codeDraft} extensions={[javascript()]} editable={!anyBusy} onChange={setCodeDraft} basicSetup={{ lineNumbers: true, foldGutter: false }} />
        )}
        {codeDirty && (
          <div className="row">
            <button className="primary" disabled={anyBusy} onClick={updateDescFromCode}>Save code & update description</button>
            <button className="link" onClick={() => setCodeDraft(node.code)}>discard</button>
          </div>
        )}
      </section>

      {node.code && !codeDirty && <ParamsPanel id={id} />}
      {node.code && <RunPanel id={id} />}
      {node.code && <ExplainPanel id={id} />}
    </div>
  );
}

/** Process 9: [tool_1 extract] parameter; [human modify]; [tool_1 modify] node_logic; [model translate]~ subtask. */
function ParamsPanel({ id }: { id: string }) {
  const s = useStore();
  const node = s.dataflow!.nodes.find((n) => n.id === id)!;
  const params = useMemo(() => extractParams(node.code), [node.code]);
  const [draft, setDraft] = useState<Record<string, string>>({});
  useEffect(() => setDraft({}), [node.code]);
  if (!params) return null;
  const keys = Object.keys(params);
  if (!keys.length) return null;

  const parse = (orig: unknown, text: string): unknown => {
    if (typeof orig === 'number') { const n = Number(text); if (Number.isNaN(n)) throw new Error(`"${text}" is not a number`); return n; }
    if (typeof orig === 'boolean') return text === 'true';
    if (typeof orig === 'string') return text;
    return JSON.parse(text);
  };
  const show = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v));

  const apply = async () => {
    let next: Params;
    try {
      next = Object.fromEntries(keys.map((k) => [k, k in draft ? parse(params[k], draft[k]) : params[k]]));
    } catch (e) {
      useStore.getState().setError(`p9:${id}`, (e as Error).message);
      return;
    }
    const code = applyParams(node.code, next);
    useStore.getState().updateNode(id, { code }, `Changed parameters of "${node.title}"`);
    const subtask = await step(`p9:${id}`, 'Updating description for new parameters…', () => api.describeCode(node.subtask, code));
    if (subtask) useStore.getState().updateNode(id, { subtask }, 'Description updated from parameters');
  };

  return (
    <section className="panel">
      <h3>Parameters</h3>
      <div className="params">
        {keys.map((k) => {
          const v = params[k];
          return (
            <label key={k}>
              <span>{k}</span>
              {typeof v === 'boolean' ? (
                <select value={draft[k] ?? String(v)} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })}>
                  <option>true</option><option>false</option>
                </select>
              ) : (
                <input type={typeof v === 'number' ? 'number' : 'text'} value={draft[k] ?? show(v)} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} />
              )}
            </label>
          );
        })}
      </div>
      {Object.keys(draft).length > 0 && (
        <div className="row">
          <button className="primary" onClick={apply}>Apply parameters</button>
          <button className="link" onClick={() => setDraft({})}>discard</button>
        </div>
      )}
      <Busy k={`p9:${id}`} />
    </section>
  );
}

/** Process 10: [tool_2 execute] -> output_data; [human select] inspection_focus; [tool_1 translate] -> output_view */
function RunPanel({ id }: { id: string }) {
  const s = useStore();
  const res = s.results[id];
  const [focus, setFocus] = useState<InspectionFocus>('table');
  const run = async () => {
    const st = useStore.getState();
    const results = await step(`p10:${id}`, 'Running…', () => api.execute(st.dataflow!, st.datasets, id));
    if (results) useStore.getState().set({ results: { ...useStore.getState().results, ...results } });
  };
  return (
    <section className="panel">
      <h3>
        Output
        <button className="small" disabled={!!s.busy[`p10:${id}`]} onClick={run}>{res ? 'Re-run' : 'Run node'}</button>
      </h3>
      <Busy k={`p10:${id}`} />
      {res && !res.ok && <div className="err">⚠ {res.error}</div>}
      {res?.ok && res.table && (
        <>
          <FocusTabs focus={focus} onChange={setFocus} />
          <OutputView table={res.table} focus={focus} />
        </>
      )}
    </section>
  );
}

/** Process 11: [human specify] explanation_request; [model generate]~ explanation */
function ExplainPanel({ id }: { id: string }) {
  const [q, setQ] = useState('');
  const [answers, setAnswers] = useState<{ q: string; a: string }[]>([]);
  const busy = useStore((s) => s.busy[`p11:${id}`]);
  const ask = async (question: string) => {
    const st = useStore.getState();
    const a = await step(`p11:${id}`, 'Explaining…', () => api.explain(st.dataflow!, id, question, st.datasets));
    if (a) { setAnswers((x) => [{ q: question, a }, ...x]); setQ(''); }
  };
  return (
    <section className="panel">
      <h3>Ask about this node</h3>
      <div className="row">
        <input value={q} placeholder="e.g. What happens to rows with missing values?" onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && q.trim() && !busy && ask(q)} />
        <button disabled={!q.trim() || !!busy} onClick={() => ask(q)}>Ask</button>
        <button className="link small" disabled={!!busy} onClick={() => ask('Explain step by step what this code does.')}>explain code</button>
      </div>
      <Busy k={`p11:${id}`} />
      {answers.map((x, i) => (
        <div key={i} className="answer">
          <div className="muted small">Q: {x.q}</div>
          <div className="prose">{x.a}</div>
        </div>
      ))}
    </section>
  );
}
