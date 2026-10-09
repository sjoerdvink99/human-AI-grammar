import { useStore, type NodeDataMap } from '../store';
import { templateVars } from '../engine/templates';
import { previewCount, runNode } from '../engine/run';
import { MODELS, type GenerationSettings, type ModelName } from '../types';
import { Shell, useNodeData } from './Shell';

export function SettingsEditor({ settings, onChange, hideModels }: { settings: GenerationSettings; onChange: (s: GenerationSettings) => void; hideModels?: boolean }) {
  const toggle = (m: ModelName) =>
    onChange({ ...settings, models: settings.models.includes(m) ? settings.models.filter((x) => x !== m) : [...settings.models, m] });
  return (
    <div className="settings nodrag">
      {!hideModels && (
        <div className="chips">
          <span className="muted">Models:</span>
          {MODELS.map((m) => (
            <button key={m} className={`chip ${settings.models.includes(m) ? 'on' : ''}`} onClick={() => toggle(m)}>
              {m}
            </button>
          ))}
        </div>
      )}
      <label className="inline">
        <span className="muted">Responses per prompt</span>
        <input type="number" min={1} max={50} value={settings.n} onChange={(e) => onChange({ ...settings, n: Math.max(1, Math.min(50, Number(e.target.value) || 1)) })} />
      </label>
      <details>
        <summary className="muted">System message</summary>
        <textarea rows={2} value={settings.systemPrompt} placeholder="Optional system message" onChange={(e) => onChange({ ...settings, systemPrompt: e.target.value })} />
      </details>
    </div>
  );
}

function ResponsePreview({ id }: { id: string }) {
  const out = useStore((s) => s.outputs[id]);
  const setInspector = useStore((s) => s.setInspector);
  if (!out) return null;
  const errors = out.responses.filter((r) => r.error).length;
  return (
    <div className="response-preview">
      <div className="preview-head">
        <span>
          {out.responses.length} responses{errors ? ` · ${errors} failed` : ''}
        </span>
        <button className="small-btn nodrag" onClick={() => setInspector(id)}>
          Inspect
        </button>
      </div>
      <div className="preview-list nowheel">
        {out.responses.slice(0, 4).map((r) => (
          <div key={r.id} className="preview-item" title={r.prompt}>
            <span className="badge">{r.model}</span> {r.error ? <span className="error-text">{r.error}</span> : r.text.slice(0, 160)}
            {r.text.length > 160 && '…'}
          </div>
        ))}
      </div>
    </div>
  );
}

function RequestCount({ id }: { id: string }) {
  useStore((s) => s.edges);
  useStore((s) => s.nodes);
  useStore((s) => s.outputs);
  const c = previewCount(id);
  return <div className="muted small">{typeof c === 'number' ? `Will send ${c} request${c === 1 ? '' : 's'}` : c}</div>;
}

/** prompt_template + generation_settings (also outer_template in process 3, downstream_template in process 11) */
export function PromptNode({ id }: { id: string }) {
  const [data, update] = useNodeData<NodeDataMap['prompt']>(id);
  const vars = templateVars(data.template);
  return (
    <Shell
      id={id}
      type="prompt"
      runnable
      inputs={vars.map((v) => ({ id: `var:${v}`, label: `{${v}}` }))}
      outputs={[{ id: 'out', label: 'responses' }]}
      extraButtons={
        <button className="icon-btn" title="Regenerate: ignore cached responses" onClick={() => runNode(id, { fresh: true })}>
          ↻
        </button>
      }
    >
      <textarea
        className="nodrag template"
        rows={4}
        value={data.template}
        placeholder={'Prompt template. Use {variable} for inputs and {#column} for metavariables.'}
        onChange={(e) => update({ template: e.target.value })}
      />
      <SettingsEditor settings={data.settings} onChange={(settings) => update({ settings })} />
      <RequestCount id={id} />
      <ResponsePreview id={id} />
    </Shell>
  );
}

/** followup_template + chat_settings (process 12) */
export function ChatTurnNode({ id }: { id: string }) {
  const [data, update] = useNodeData<NodeDataMap['chatTurn']>(id);
  const carried = new Set(useStore((s) => {
    const e = s.edges.find((e) => e.target === id && e.targetHandle === 'responses');
    const rs = e ? s.outputs[e.source]?.responses ?? [] : [];
    return rs.flatMap((r) => [...Object.keys(r.vars), ...Object.keys(r.metavars)]).join('|');
  }).split('|'));
  const freeVars = templateVars(data.template).filter((v) => !carried.has(v));
  return (
    <Shell
      id={id}
      type="chatTurn"
      runnable
      inputs={[{ id: 'responses', label: 'past conversations' }, ...freeVars.map((v) => ({ id: `var:${v}`, label: `{${v}}` }))]}
      outputs={[{ id: 'out', label: 'responses' }]}
      extraButtons={
        <button className="icon-btn" title="Regenerate: ignore cached responses" onClick={() => runNode(id, { fresh: true })}>
          ↻
        </button>
      }
    >
      <textarea className="nodrag template" rows={3} value={data.template} placeholder="Follow-up message (may use {variables})" onChange={(e) => update({ template: e.target.value })} />
      <label className="inline nodrag">
        <input type="checkbox" checked={data.sameModel} onChange={(e) => update({ sameModel: e.target.checked })} />
        <span>Continue with the model that gave each response</span>
      </label>
      <SettingsEditor settings={data.settings} hideModels={data.sameModel} onChange={(settings) => update({ settings })} />
      <RequestCount id={id} />
      <ResponsePreview id={id} />
    </Shell>
  );
}
