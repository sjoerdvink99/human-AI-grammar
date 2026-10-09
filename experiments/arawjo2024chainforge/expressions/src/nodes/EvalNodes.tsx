import { useStore, type NodeDataMap, type NodeType } from '../store';
import { CodeEditor } from '../components/CodeEditor';
import { MODELS, type EvalRule, type GroundTruthRule, type ModelName, type ScorerSettings } from '../types';
import { Shell, useNodeData } from './Shell';

function EvalSummary({ id }: { id: string }) {
  const out = useStore((s) => s.outputs[id]);
  const setInspector = useStore((s) => s.setInspector);
  if (!out) return null;
  const vals = out.responses.map((r) => r.evals[id]?.value).filter((v) => v !== null && v !== undefined);
  const kind = out.responses[0]?.evals[id]?.kind;
  const unscored = out.responses.length - vals.length;
  let text = '';
  if (kind === 'categorical') {
    const pass = vals.filter((v) => v === true).length;
    text = `${pass}/${vals.length} passed (${vals.length ? Math.round((100 * pass) / vals.length) : 0}%)`;
  } else if (vals.length) {
    const nums = vals as number[];
    const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
    text = `mean ${mean.toFixed(2)} · min ${Math.min(...nums)} · max ${Math.max(...nums)}`;
  }
  return (
    <div className="preview-head">
      <span>
        {text}
        {unscored ? ` · ${unscored} without a value` : ''}
      </span>
      <button className="small-btn nodrag" onClick={() => setInspector(id)}>
        Inspect
      </button>
    </div>
  );
}

const io = { inputs: [{ id: 'responses', label: 'responses' }], outputs: [{ id: 'out', label: 'evaluated' }] };

/** evaluation_rule → evaluation_scores (categorical) */
export function SimpleEvalNode({ id }: { id: string }) {
  const [data, update] = useNodeData<NodeDataMap['simpleEval']>(id);
  const set = (p: Partial<EvalRule>) => update({ rule: { ...data.rule, ...p } });
  return (
    <Shell id={id} type="simpleEval" runnable {...io}>
      <div className="rule nodrag">
        <span>Response</span>
        <select value={data.rule.operator} onChange={(e) => set({ operator: e.target.value as EvalRule['operator'] })}>
          <option value="contains">contains</option>
          <option value="not_contains">does not contain</option>
          <option value="starts_with">starts with</option>
          <option value="ends_with">ends with</option>
          <option value="equals">equals</option>
          <option value="regex">matches regex</option>
        </select>
        <input value={data.rule.value} placeholder="value, {var} or {#column}" onChange={(e) => set({ value: e.target.value })} />
      </div>
      <label className="inline nodrag">
        <input type="checkbox" checked={data.rule.caseSensitive} onChange={(e) => set({ caseSensitive: e.target.checked })} /> case sensitive
      </label>
      <EvalSummary id={id} />
    </Shell>
  );
}

/** ground_truth_rule → ground_truth_scores (categorical) */
export function GroundTruthNode({ id }: { id: string }) {
  const [data, update] = useNodeData<NodeDataMap['groundTruth']>(id);
  const set = (p: Partial<GroundTruthRule>) => update({ rule: { ...data.rule, ...p } });
  const columns = useStore((s) => {
    const e = s.edges.find((e) => e.target === id && e.targetHandle === 'responses');
    const rs = e ? s.outputs[e.source]?.responses ?? [] : [];
    return [...new Set(rs.flatMap((r) => [...Object.keys(r.metavars), ...Object.keys(r.vars)]))].filter((c) => !c.startsWith('__')).join('|');
  });
  const options = columns ? columns.split('|') : [];
  return (
    <Shell id={id} type="groundTruth" runnable {...io}>
      <div className="rule nodrag">
        <span>Response</span>
        <select value={data.rule.operator} onChange={(e) => set({ operator: e.target.value as GroundTruthRule['operator'] })}>
          <option value="contains">contains</option>
          <option value="equals">equals</option>
          <option value="starts_with">starts with</option>
        </select>
        <span>column</span>
        {options.length ? (
          <select value={data.rule.column} onChange={(e) => set({ column: e.target.value })}>
            {!options.includes(data.rule.column) && <option value={data.rule.column}>{data.rule.column}</option>}
            {options.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        ) : (
          <input value={data.rule.column} onChange={(e) => set({ column: e.target.value })} />
        )}
      </div>
      <label className="inline nodrag">
        <input type="checkbox" checked={data.rule.normalize} onChange={(e) => set({ normalize: e.target.checked })} /> ignore case, spaces and punctuation
      </label>
      <EvalSummary id={id} />
    </Shell>
  );
}

/** evaluation_code → code_evaluation_scores (numeric) */
export function CodeEvalNode({ id }: { id: string }) {
  const [data, update] = useNodeData<NodeDataMap['codeEval']>(id);
  return (
    <Shell id={id} type="codeEval" runnable width={420} {...io}>
      <CodeEditor value={data.code} onChange={(code) => update({ code })} />
      <EvalSummary id={id} />
    </Shell>
  );
}

function ScorerSettingsEditor({ settings, onChange, showScale }: { settings: ScorerSettings; onChange: (s: ScorerSettings) => void; showScale: boolean }) {
  return (
    <div className="settings nodrag">
      <label className="inline">
        <span className="muted">Scorer model</span>
        <select value={settings.model} onChange={(e) => onChange({ ...settings, model: e.target.value as ModelName })}>
          {MODELS.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
      </label>
      {showScale && (
        <label className="inline">
          <span className="muted">Scale</span>
          <input type="number" value={settings.scaleMin} onChange={(e) => onChange({ ...settings, scaleMin: Number(e.target.value) })} />
          <span>to</span>
          <input type="number" value={settings.scaleMax} onChange={(e) => onChange({ ...settings, scaleMax: Number(e.target.value) })} />
        </label>
      )}
    </div>
  );
}

function LLMNode({ id, type }: { id: string; type: Extract<NodeType, 'llmScorer' | 'llmExtractor'> }) {
  const [data, update] = useNodeData<NodeDataMap['llmScorer']>(id);
  const out = useStore((s) => s.outputs[id]);
  return (
    <Shell id={id} type={type} runnable width={380} {...io}>
      <textarea
        className="nodrag template"
        rows={3}
        value={data.prompt}
        placeholder={type === 'llmScorer' ? 'Scoring rubric' : 'Which number to extract from each response'}
        onChange={(e) => update({ prompt: e.target.value })}
      />
      <ScorerSettingsEditor settings={data.settings} showScale={type === 'llmScorer'} onChange={(settings) => update({ settings })} />
      <EvalSummary id={id} />
      {type === 'llmExtractor' && out && (
        // extraction_view: each response next to the value extracted from it
        <div className="table-wrap nodrag nowheel small-table">
          <table className="data-table">
            <thead>
              <tr>
                <th>model</th>
                <th>response</th>
                <th>value</th>
              </tr>
            </thead>
            <tbody>
              {out.responses.slice(0, 50).map((r) => (
                <tr key={r.id}>
                  <td>{r.model}</td>
                  <td title={r.text}>{r.text.slice(0, 90)}</td>
                  <td className={r.evals[id]?.value === null ? 'error-text' : ''} title={r.evals[id]?.note}>
                    {r.evals[id]?.value === null ? '—' : String(r.evals[id]?.value)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Shell>
  );
}

export const LLMScorerNode = ({ id }: { id: string }) => <LLMNode id={id} type="llmScorer" />;
export const LLMExtractorNode = ({ id }: { id: string }) => <LLMNode id={id} type="llmExtractor" />;
