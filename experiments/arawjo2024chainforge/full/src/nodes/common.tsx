import { useState, type ReactNode } from 'react';
import { Handle, Position, useReactFlow } from '@xyflow/react';
import type { LLMSpec, RunStatus } from '../types';
import { useApp } from '../context';
import { uid } from '../lib/flow';

export function useUpdate(id: string) {
  const { updateNodeData } = useReactFlow();
  return (patch: Record<string, unknown>) => updateNodeData(id, patch);
}

export function NodeShell({ id, data, kind, color, children, runnable, inspectable, width = 340 }: {
  id: string; data: Record<string, any>; kind: string; color: string; children: ReactNode; runnable?: boolean; inspectable?: boolean; width?: number;
}) {
  const update = useUpdate(id);
  const { run, inspect } = useApp();
  const status: RunStatus = data.status ?? 'idle';
  const p = data.progress;
  return (
    <div className={`node node-${status}`} style={{ width, borderTopColor: color }}>
      <div className="node-header">
        <span className="node-kind" style={{ background: color }}>{kind}</span>
        <input className="node-name nodrag" value={data.name ?? ''} onChange={(e) => update({ name: e.target.value })} />
        {inspectable && <button className="icon-btn" title="Inspect responses" onClick={() => inspect(id)}>🔍</button>}
        {runnable && (
          <button className="run-btn" disabled={status === 'running'} onClick={() => run(id).catch(() => {})}>
            {status === 'running' ? '…' : '▶ Run'}
          </button>
        )}
      </div>
      {status === 'running' && p && (
        <div className="progress"><div style={{ width: `${(100 * p.done) / Math.max(1, p.total)}%` }} /><span>{p.done}/{p.total}</span></div>
      )}
      <div className="node-body">{children}</div>
      {data.error && <div className="error small">{data.error}</div>}
      {data.lastRunAt && status !== 'running' && <div className="muted tiny">last run {data.lastRunAt}</div>}
    </div>
  );
}


export const newLLM = (model = 'haiku', label?: string): LLMSpec => ({ id: uid('l'), label: label ?? model, model, system: '', temperature: 1 });

/** Editor for generation_settings: a list of models with per-model settings. */
export function LLMList({ llms, onChange, single }: { llms: LLMSpec[]; onChange: (l: LLMSpec[]) => void; single?: boolean }) {
  const { models } = useApp();
  const [open, setOpen] = useState<string | null>(null);
  const set = (i: number, patch: Partial<LLMSpec>) => onChange(llms.map((l, k) => (k === i ? { ...l, ...patch } : l)));
  return (
    <div className="llm-list nodrag">
      {llms.map((l, i) => (
        <div key={l.id} className="llm-item">
          <div className="llm-row">
            <button className="llm-chip" onClick={() => setOpen(open === l.id ? null : l.id)} title="Edit model settings">
              {l.label} <span className="muted">({l.model}{l.system ? ', sys' : ''})</span> ⚙
            </button>
            {!single && llms.length > 1 && <button className="icon-btn" onClick={() => onChange(llms.filter((_, k) => k !== i))}>✕</button>}
          </div>
          {open === l.id && (
            <div className="llm-settings">
              <label>label <input value={l.label} onChange={(e) => set(i, { label: e.target.value })} /></label>
              <label>model
                <select value={l.model} onChange={(e) => set(i, { model: e.target.value })}>{models.map((m) => <option key={m}>{m}</option>)}</select>
              </label>
              <label>temperature <input type="number" min={0} max={2} step={0.1} value={l.temperature} onChange={(e) => set(i, { temperature: Number(e.target.value) })} />
                <span className="muted tiny">(not applied by the Claude CLI provider)</span></label>
              <label>system message <textarea rows={2} value={l.system} onChange={(e) => set(i, { system: e.target.value })} /></label>
            </div>
          )}
        </div>
      ))}
      {!single && (
        <button className="add-btn" onClick={() => {
          const base = models[llms.length % models.length] ?? 'haiku';
          const taken = new Set(llms.map((l) => l.label));
          let label = base, k = 2;
          while (taken.has(label)) label = `${base} ${k++}`;
          onChange([...llms, newLLM(base, label)]);
        }}>+ model</button>
      )}
    </div>
  );
}

export function InPort({ id, label }: { id: string; label: string }) {
  return (
    <div className="port-row in">
      <Handle type="target" position={Position.Left} id={id} />
      <span className="port-label">{label}</span>
    </div>
  );
}
export function OutPort({ label, id = 'out' }: { label: string; id?: string }) {
  return (
    <div className="port-row out">
      <span className="port-label">{label}</span>
      <Handle type="source" position={Position.Right} id={id} />
    </div>
  );
}
