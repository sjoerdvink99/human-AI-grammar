// Processes 3–6: refined task (r8), plan (r9), code (r10), evaluation (r11),
// explanation (r12, editable → P5) and edit instruction (r13 → P6).
import { useEffect, useState } from 'react';
import type { CodeVersion, Evaluation, Plan } from '../types';
import { Code, DataTable, ErrorBox, Panel, Spinner } from './common';

const STAGES: [string, string][] = [
  ['refine', 'Refining task (model_1)'],
  ['plan', 'Decomposing into steps (model_2)'],
  ['code', 'Writing code (model_2)'],
  ['evaluate', 'Checking code on the data (tool_2)'],
  ['repair', 'Repairing code from errors (P4 · model_2)'],
  ['edit', 'Editing code (model_3)'],
];

export function CodePanel(props: {
  refinedTask: string | null; plan: Plan | null; code: string | null; versions: CodeVersion[];
  evaluation: Evaluation | null; evaluationStale: boolean; repairs: number;
  explanation: string; busy: string | null; error: string | null;
  onApplyExplanation: (edited: string) => void; onInstruction: (instruction: string) => void;
  onEvaluate: () => void; onRepair: () => void; onRevert: (v: CodeVersion) => void;
}) {
  const { code, evaluation, busy } = props;
  const [draft, setDraft] = useState(props.explanation); // r12_2 while the human edits
  const [instruction, setInstruction] = useState('');     // r13
  const [showVersion, setShowVersion] = useState<number | null>(null);
  useEffect(() => setDraft(props.explanation), [props.explanation]);
  const stage = STAGES.find(([k]) => k === busy);
  const errLines = evaluation?.errors.map((e) => e.line).filter((l): l is number => !!l) ?? [];
  const viewing = showVersion !== null ? props.versions[showVersion] : null;

  return (
    <Panel title="Code" tag="P3–P6 · r10">
      {stage && <Spinner label={stage[1] + '…'} />}
      <ErrorBox error={props.error} />
      {!code && !busy && <p className="muted">Describe a task and press “Generate code”. The assistant refines the task, plans steps, writes pandas code and checks it on your tables.</p>}

      {props.refinedTask && (
        <details className="fold">
          <summary>Refined task <span className="tag">r8</span></summary>
          <p className="prose">{props.refinedTask}</p>
        </details>
      )}
      {props.plan && (
        <details className="fold">
          <summary>Plan · {props.plan.steps.length} steps <span className="tag">r9</span></summary>
          <ol className="plan">{props.plan.steps.map((s) => (
            <li key={s.id}><b>{s.title}</b> — {s.description} <span className="muted small">({s.inputs.join(', ')} → {s.output})</span></li>
          ))}</ol>
        </details>
      )}

      {code && <>
        <div className="row between">
          <div className="label">pandas code <span className="tag">r10 · v{props.versions.length}</span></div>
          {props.versions.length > 1 && (
            <select value={showVersion ?? ''} onChange={(e) => setShowVersion(e.target.value === '' ? null : Number(e.target.value))}>
              <option value="">current (v{props.versions.length})</option>
              {props.versions.slice(0, -1).map((v, i) => <option key={i} value={i}>v{i + 1} · {v.origin}</option>).reverse()}
            </select>
          )}
        </div>
        {viewing ? <>
          <Code code={viewing.code} />
          <div className="row gap"><button onClick={() => { props.onRevert(viewing); setShowVersion(null); }}>Revert to v{showVersion! + 1}</button>
            <button className="ghost" onClick={() => setShowVersion(null)}>Back to current</button></div>
        </> : <Code code={code} highlightLines={props.evaluationStale ? [] : errLines} />}

        <div className="evaluation">
          <div className="row between">
            <div className="label">Check <span className="tag">r11</span>
              {evaluation && !props.evaluationStale && (evaluation.ok ? <span className="ok">runs ✓</span> : <span className="bad">{evaluation.errors.length} error(s)</span>)}
              {props.evaluationStale && <span className="muted small"> code changed since last check</span>}
              {props.repairs > 0 && <span className="muted small"> · auto-repaired {props.repairs}×</span>}
            </div>
            <div className="row gap">
              <button className="ghost small" onClick={props.onEvaluate} disabled={!!busy}>Check again</button>
              {evaluation && !evaluation.ok && !props.evaluationStale && <button className="small" onClick={props.onRepair} disabled={!!busy}>Repair</button>}
            </div>
          </div>
          {evaluation && !props.evaluationStale && <>
            {evaluation.errors.map((e, i) => <div key={i} className="error small">{e.kind}{e.line ? ` (line ${e.line})` : ''}: {e.message}</div>)}
            {evaluation.warnings.map((w, i) => <div key={i} className="warn small">{w}</div>)}
            {evaluation.outputPreview && <DataTable {...evaluation.outputPreview} max={5} />}
          </>}
        </div>

        <div className="label">Explanation — edit the steps to change the code <span className="tag">P5 · r12</span></div>
        <textarea className="explanation" rows={Math.max(4, draft.split('\n').length + 1)} value={draft} onChange={(e) => setDraft(e.target.value)} />
        <div className="row gap">
          <button disabled={draft === props.explanation || !!busy} onClick={() => props.onApplyExplanation(draft)}>Update code from steps</button>
          {draft !== props.explanation && <button className="ghost" onClick={() => setDraft(props.explanation)}>Discard edits</button>}
        </div>

        <div className="label">Ask for a change <span className="tag">P6 · r13</span></div>
        <div className="row gap">
          <input className="grow" value={instruction} onChange={(e) => setInstruction(e.target.value)} placeholder="e.g. also include customers with no orders"
            onKeyDown={(e) => { if (e.key === 'Enter' && instruction.trim() && !busy) { props.onInstruction(instruction); setInstruction(''); } }} />
          <button disabled={!instruction.trim() || !!busy} onClick={() => { props.onInstruction(instruction); setInstruction(''); }}>Apply</button>
        </div>
      </>}
    </Panel>
  );
}
