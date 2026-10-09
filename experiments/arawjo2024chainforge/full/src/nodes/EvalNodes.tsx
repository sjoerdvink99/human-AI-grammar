// Evaluators: Simple (process 4, 6, 10), Code (5), LLM Scorer (7), LLM Extractor (8)
import { useMemo } from 'react';
import { useEdges, useNodes, type NodeProps } from '@xyflow/react';
import { NodeShell, InPort, OutPort, LLMList, useUpdate } from './common';
import { Plot, sharedDomain } from '../components/Plot';
import type { ResponseRecord, RunSnapshot, SimpleRule } from '../types';
import { groupKeys, inputResponses } from '../lib/flow';

function useInputVars(id: string) {
  const nodes = useNodes();
  const edges = useEdges();
  return useMemo(() => {
    const rs = inputResponses({ nodes: nodes as any, edges: edges as any }, id);
    return { count: rs.reduce((s, r) => s + r.texts.length, 0), keys: groupKeys(rs) };
  }, [nodes, edges, id]);
}

/** Inline evaluation plot; earlier runs kept for comparison (process 10). */
export function EvalResults({ id, data }: { id: string; data: Record<string, any> }) {
  const update = useUpdate(id);
  const results: ResponseRecord[] = data.results ?? [];
  const history: RunSnapshot[] = data.history ?? [];
  if (!results.length) return null;
  const key = data.name || id;
  const groupBy = data.plotGroupBy && groupKeys(results).includes(data.plotGroupBy) ? data.plotGroupBy : 'LLM';
  const cmp: number = data.compareRun ?? -1;
  const baseline = cmp >= 0 ? history[cmp] : undefined;
  const domain = sharedDomain([results, baseline?.results ?? []], key);
  return (
    <div className="eval-results nodrag">
      <div className="inline small">
        group by <select value={groupBy} onChange={(e) => update({ plotGroupBy: e.target.value })}>{groupKeys(results).map((k) => <option key={k}>{k}</option>)}</select>
        {history.length > 0 && (
          <>compare with <select value={cmp} onChange={(e) => update({ compareRun: Number(e.target.value) })}>
            <option value={-1}>—</option>
            {history.map((h, i) => <option key={i} value={i}>run {i + 1} ({h.at})</option>)}
          </select></>
        )}
      </div>
      <Plot responses={results} evalKey={key} groupBy={groupBy} title={baseline ? `current (${data.lastRunAt})` : undefined} domain={domain} width={340} />
      {baseline && <Plot responses={baseline.results} evalKey={key} groupBy={groupBy} title={`earlier run (${baseline.at})`} domain={domain} width={340} />}
    </div>
  );
}

const OPS: SimpleRule['op'][] = ['contains', 'equals', 'starts with', 'ends with', 'matches regex'];

export function SimpleEvalNode({ id, data }: NodeProps) {
  const d = data as Record<string, any>;
  const update = useUpdate(id);
  const rule: SimpleRule = d.rule;
  const set = (p: Partial<SimpleRule>) => update({ rule: { ...rule, ...p } });
  const { count, keys } = useInputVars(id);
  const varKeys = keys.filter((k) => k !== 'LLM').map((k) => k.replace(/^#/, ''));
  return (
    <NodeShell id={id} data={d} kind="Simple Evaluator" color="#10b981" runnable inspectable width={360}>
      <OutPort label="evaluated responses" />
      <InPort id="responses" label={`responses (${count})`} />
      <div className="rule nodrag">
        <span>response</span>
        <select value={rule.negate ? 'not' : ''} onChange={(e) => set({ negate: e.target.value === 'not' })}><option value="">does</option><option value="not">does not</option></select>
        <select value={rule.op} onChange={(e) => set({ op: e.target.value as SimpleRule['op'] })}>{OPS.map((o) => <option key={o}>{o}</option>)}</select>
        <select value={rule.compareTo} onChange={(e) => set({ compareTo: e.target.value as SimpleRule['compareTo'] })}>
          <option value="value">the value</option><option value="variable">the variable / column</option>
        </select>
        {rule.compareTo === 'value'
          ? <input value={rule.value} placeholder="text" onChange={(e) => set({ value: e.target.value })} />
          : <select value={rule.variable} onChange={(e) => set({ variable: e.target.value })}>
              <option value="">choose…</option>{[...new Set(varKeys)].map((k) => <option key={k}>{k}</option>)}
            </select>}
        <label className="check"><input type="checkbox" checked={rule.caseSensitive} onChange={(e) => set({ caseSensitive: e.target.checked })} /> case sensitive</label>
      </div>
      <EvalResults id={id} data={d} />
    </NodeShell>
  );
}

export function CodeEvalNode({ id, data }: NodeProps) {
  const d = data as Record<string, any>;
  const update = useUpdate(id);
  const { count } = useInputVars(id);
  return (
    <NodeShell id={id} data={d} kind="Code Evaluator" color="#14b8a6" runnable inspectable width={400}>
      <OutPort label="evaluated responses" />
      <InPort id="responses" label={`responses (${count})`} />
      <div className="inline nodrag">
        <select value={d.language} onChange={(e) => {
          const language = e.target.value;
          update({ language, code: language === 'python' ? PY_DEFAULT : JS_DEFAULT });
        }}>
          <option value="javascript">JavaScript</option><option value="python">Python</option>
        </select>
        <span className="muted tiny">define evaluate(response) → number | boolean. response has text, prompt, {d.language === 'python' ? 'var, meta' : 'vars, meta'}, llm</span>
      </div>
      <textarea className="code nodrag nowheel" spellCheck={false} rows={7} value={d.code} onChange={(e) => update({ code: e.target.value })} />
      <EvalResults id={id} data={d} />
    </NodeShell>
  );
}
export const JS_DEFAULT = `function evaluate(response) {\n  // e.g. response length in characters\n  return response.text.length;\n}`;
export const PY_DEFAULT = `def evaluate(response):\n    # e.g. response length in characters\n    return len(response.text)`;

export function LLMScorerNode({ id, data }: NodeProps) {
  const d = data as Record<string, any>;
  const update = useUpdate(id);
  const { count } = useInputVars(id);
  return (
    <NodeShell id={id} data={d} kind="LLM Scorer" color="#ec4899" runnable inspectable width={380}>
      <OutPort label="scored responses" />
      <InPort id="responses" label={`responses (${count})`} />
      <label className="block">Scoring criteria
        <textarea className="nodrag nowheel" rows={4} value={d.prompt} onChange={(e) => update({ prompt: e.target.value })} />
      </label>
      <div className="section-title">Scoring model</div>
      <LLMList single llms={[d.llm]} onChange={([llm]) => update({ llm })} />
      <EvalResults id={id} data={d} />
    </NodeShell>
  );
}

/** extraction_view: raw model output, parsed value, and whether it matched the required format. */
export function LLMExtractNode({ id, data }: NodeProps) {
  const d = data as Record<string, any>;
  const update = useUpdate(id);
  const { count } = useInputVars(id);
  const key = d.name || id;
  const results: ResponseRecord[] = d.results ?? [];
  const raw: Record<string, string[]> = d.raw ?? {};
  const rows = results.flatMap((r) => r.texts.map((t, i) => ({ r, t, raw: raw[r.id]?.[i] ?? '', v: r.evals[key]?.[i] ?? null })));
  const ok = rows.filter((x) => x.v !== null).length;
  return (
    <NodeShell id={id} data={d} kind="LLM Extractor" color="#f43f5e" runnable inspectable width={440}>
      <OutPort label="value-annotated responses" />
      <InPort id="responses" label={`responses (${count})`} />
      <label className="block">Extraction instruction
        <textarea className="nodrag nowheel" rows={3} value={d.prompt} onChange={(e) => update({ prompt: e.target.value })} />
      </label>
      <div className="section-title">Extraction model</div>
      <LLMList single llms={[d.llm]} onChange={([llm]) => update({ llm })} />
      {rows.length > 0 && (
        <>
          <div className={`small ${ok === rows.length ? 'ok-text' : 'error'}`}>{ok}/{rows.length} outputs are plain numbers{ok < rows.length ? ' — revise the instruction and run again' : ''}</div>
          <div className="extract-view nodrag nowheel">
            <table>
              <thead><tr><th>LLM</th><th>response</th><th>model output</th><th>value</th></tr></thead>
              <tbody>
                {rows.map((x, i) => (
                  <tr key={i} className={x.v === null ? 'bad-row' : ''}>
                    <td>{x.r.llm}</td><td title={x.t}>{x.t.slice(0, 80)}{x.t.length > 80 ? '…' : ''}</td><td><code>{x.raw}</code></td><td>{x.v === null ? '✗' : String(x.v)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </NodeShell>
  );
}
