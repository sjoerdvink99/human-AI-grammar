/**
 * Evaluator nodes.
 *  Simple Evaluator  r17/r34 → [tool evaluate] → r22/r35 → r23/r36 → chart r24/r37
 *  Code Evaluator    r25 → [tool execute] → r26 → r27 → chart r28
 *  LLM Scorer        r38 + r39 → r40 → [model_2 evaluate] → r41 → r42 → chart r43
 *  LLM Extractor     r44 + r39 → r45 → [model_2 extract] → r46 → r47 → chart r48
 * Each keeps earlier runs: the previous chart stays next to the current one (P10: r24 vs r56).
 */
import type { NodeProps } from '@xyflow/react';
import { useState } from 'react';
import { useStore } from '../../store';
import { MODELS, type CodeEvalData, type LLMExtractData, type LLMScorerData, type SimpleEvalData } from '../../types';
import { runEvaluator } from '../../engine/run';
import { defaultGroup, groupOptions } from '../../engine/group';
import { EvalChart, runSummary } from '../charts';
import { Shell } from './Shell';

function EvalResults({ id }: { id: string }) {
  const runs = useStore((s) => s.evalRuns[id]);
  const set = useStore((s) => s.set);
  const [groupBy, setGroupBy] = useState<string | null>(null);
  const [showPrev, setShowPrev] = useState(true);
  if (!runs?.length) return null;
  const cur = runs[runs.length - 1];
  const prev = runs.length > 1 ? runs[runs.length - 2] : null;
  const gb = groupBy ?? defaultGroup(cur.records);
  return (
    <div className="eval-results">
      <div className="row">
        <label className="nodrag small">
          group by
          <select value={gb} onChange={(e) => setGroupBy(e.target.value)}>
            {groupOptions(cur.records).map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <button className="nodrag link" onClick={() => set({ drilldown: id })} title="Open the enlarged view to select a response">
          details
        </button>
      </div>
      <div className="sub">Current run · {runSummary(cur.records)}</div>
      <div className="nodrag">
        <EvalChart records={cur.records} groupBy={gb} width={290} onGroupClick={() => set({ drilldown: id })} />
      </div>
      {prev && (
        <>
          <button className="nodrag link" onClick={() => setShowPrev(!showPrev)}>
            {showPrev ? '▾' : '▸'} previous run · {runSummary(prev.records)}
          </button>
          {showPrev && (
            <div className="nodrag prev-chart">
              <EvalChart records={prev.records} groupBy={gb} width={290} />
            </div>
          )}
        </>
      )}
      {runs.length > 2 && (
        <details className="nodrag history">
          <summary>{runs.length} runs</summary>
          <ol>
            {runs.map((r) => (
              <li key={r.at}>
                {new Date(r.at).toLocaleTimeString()} — {runSummary(r.records)}
              </li>
            ))}
          </ol>
        </details>
      )}
    </div>
  );
}

const OPERATORS = [
  ['contains', 'contains'],
  ['equals', 'equals'],
  ['starts_with', 'starts with'],
  ['ends_with', 'ends with'],
  ['regex', 'matches regex'],
] as const;

export function SimpleEvalNode({ id, data }: NodeProps) {
  const d = data as unknown as SimpleEvalData;
  const update = useStore((s) => s.updateData);
  const spec = d.spec;
  const set = (p: Partial<typeof spec>) => update(id, { spec: { ...spec, ...p } });
  return (
    <Shell id={id} kind="simpleeval" label={d.label} data={data} input onRun={() => runEvaluator(id)} width={320}>
      <div className="row wrap">
        <span>response</span>
        <label className="nodrag small">
          <input type="checkbox" checked={spec.negate} onChange={(e) => set({ negate: e.target.checked })} /> not
        </label>
        <select className="nodrag" value={spec.operator} onChange={(e) => set({ operator: e.target.value as any })}>
          {OPERATORS.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </div>
      <input
        className="nodrag"
        placeholder="value — may use {variable} or {#column}"
        value={spec.value}
        onChange={(e) => set({ value: e.target.value })}
      />
      <label className="nodrag small">
        <input type="checkbox" checked={spec.caseSensitive} onChange={(e) => set({ caseSensitive: e.target.checked })} /> case sensitive
      </label>
      <EvalResults id={id} />
    </Shell>
  );
}

export function CodeEvalNode({ id, data }: NodeProps) {
  const d = data as unknown as CodeEvalData;
  const update = useStore((s) => s.updateData);
  return (
    <Shell id={id} kind="codeeval" label={d.label} data={data} input onRun={() => runEvaluator(id)} width={360}>
      <div className="row">
        <select className="nodrag" value={d.language} onChange={(e) => update(id, { language: e.target.value })}>
          <option value="javascript">JavaScript</option>
          <option value="python">Python</option>
        </select>
        <span className="hint">define evaluate(response) → number or boolean</span>
      </div>
      <textarea
        className="nodrag nowheel code"
        spellCheck={false}
        rows={7}
        value={d.code}
        onChange={(e) => update(id, { code: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === 'Tab') {
            e.preventDefault();
            const t = e.currentTarget;
            const s = t.selectionStart;
            update(id, { code: d.code.slice(0, s) + '  ' + d.code.slice(t.selectionEnd) });
            requestAnimationFrame(() => t.setSelectionRange(s + 2, s + 2));
          }
        }}
      />
      <EvalResults id={id} />
    </Shell>
  );
}

function ModelSelect({ value, onChange }: { value: string; onChange: (m: string) => void }) {
  return (
    <label className="nodrag small">
      scorer model
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {MODELS.map((m) => (
          <option key={m}>{m}</option>
        ))}
      </select>
    </label>
  );
}

export function LLMScorerNode({ id, data }: NodeProps) {
  const d = data as unknown as LLMScorerData;
  const update = useStore((s) => s.updateData);
  return (
    <Shell id={id} kind="llmscorer" label={d.label} data={data} input onRun={() => runEvaluator(id)} width={320}>
      <textarea className="nodrag nowheel" rows={3} placeholder="Grading criteria" value={d.criteria} onChange={(e) => update(id, { criteria: e.target.value })} />
      <div className="row wrap">
        <label className="nodrag small">
          scale
          <input type="number" value={d.min} onChange={(e) => update(id, { min: Number(e.target.value) })} />–
          <input type="number" value={d.max} onChange={(e) => update(id, { max: Number(e.target.value) })} />
        </label>
        <ModelSelect value={d.model} onChange={(model) => update(id, { model })} />
      </div>
      <EvalResults id={id} />
    </Shell>
  );
}

export function LLMExtractNode({ id, data }: NodeProps) {
  const d = data as unknown as LLMExtractData;
  const update = useStore((s) => s.updateData);
  return (
    <Shell id={id} kind="llmextract" label={d.label} data={data} input onRun={() => runEvaluator(id)} width={320}>
      <textarea
        className="nodrag nowheel"
        rows={3}
        placeholder="Which number to extract from each response"
        value={d.instruction}
        onChange={(e) => update(id, { instruction: e.target.value })}
      />
      <ModelSelect value={d.model} onChange={(model) => update(id, { model })} />
      <EvalResults id={id} />
    </Shell>
  );
}
