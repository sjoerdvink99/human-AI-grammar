/** Prompt (r1/r57/r63 + r3/r58), Chat Turn (r10 + r11 + r3) and Split (r64) nodes */
import { Handle, Position, useUpdateNodeInternals, type NodeProps } from '@xyflow/react';
import { useEffect, useState } from 'react';
import { useStore } from '../../store';
import { MODELS, type ChatTurnData, type ModelSettings, type PromptData, type SplitData } from '../../types';
import { extractVars } from '../../engine/template';
import { runPromptNode } from '../../engine/run';
import { outputRecords } from '../../engine/graph';
import { Shell } from './Shell';

function VarHandles({ id, vars }: { id: string; vars: string[] }) {
  const updateInternals = useUpdateNodeInternals();
  const key = vars.join('|');
  useEffect(() => updateInternals(id), [key, id, updateInternals]);
  return (
    <div className="var-handles">
      {vars.map((v) => (
        <div key={v} className="var-handle">
          <Handle type="target" position={Position.Left} id={v} className="handle" />
          <span>{`{${v}}`}</span>
        </div>
      ))}
    </div>
  );
}

export function SettingsEditor({ value, onChange }: { value: ModelSettings; onChange: (s: ModelSettings) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="settings">
      <div className="row wrap">
        {MODELS.map((m) => (
          <label key={m} className="chip nodrag">
            <input
              type="checkbox"
              checked={value.models.includes(m)}
              onChange={(e) => onChange({ ...value, models: e.target.checked ? [...value.models, m] : value.models.filter((x) => x !== m) })}
            />
            {m}
          </label>
        ))}
        <label className="nodrag small">
          samples
          <input type="number" min={1} max={20} value={value.n} onChange={(e) => onChange({ ...value, n: Number(e.target.value) || 1 })} />
        </label>
        <button className="nodrag link" onClick={() => setOpen(!open)}>
          {open ? 'hide system' : 'system…'}
        </button>
      </div>
      {open && (
        <textarea
          className="nodrag nowheel"
          rows={2}
          placeholder="System message (optional)"
          value={value.system}
          onChange={(e) => onChange({ ...value, system: e.target.value })}
        />
      )}
    </div>
  );
}

function ResultsFooter({ id }: { id: string }) {
  const n = useStore((s) => outputRecords(s.graph(), id).length);
  const set = useStore((s) => s.set);
  if (!n) return null;
  return (
    <div className="row footer">
      <span>{n} responses</span>
      <button className="nodrag link" onClick={() => set({ selectedNode: id })}>
        inspect
      </button>
      <button className="nodrag link" onClick={() => set({ tableFor: id })}>
        table
      </button>
    </div>
  );
}

export function PromptNode({ id, data }: NodeProps) {
  const d = data as unknown as PromptData;
  const update = useStore((s) => s.updateData);
  const vars = extractVars(d.template);
  return (
    <Shell id={id} kind="prompt" label={d.label} data={data} onRun={() => runPromptNode(id)} width={340}>
      <VarHandles id={id} vars={vars} />
      <textarea
        className="nodrag nowheel prompt"
        rows={4}
        placeholder="Write a prompt. Use {variable} for inputs and {#column} for table columns."
        value={d.template}
        onChange={(e) => update(id, { template: e.target.value })}
      />
      <SettingsEditor value={d.settings} onChange={(settings) => update(id, { settings })} />
      <ResultsFooter id={id} />
    </Shell>
  );
}

export function ChatTurnNode({ id, data }: NodeProps) {
  const d = data as unknown as ChatTurnData;
  const update = useStore((s) => s.updateData);
  const vars = extractVars(d.template);
  const setHist = (history: ChatTurnData['history']) => update(id, { history });
  return (
    <Shell id={id} kind="chat" label={d.label} data={data} onRun={() => runPromptNode(id)} width={340}>
      <VarHandles id={id} vars={vars} />
      <div className="sub">Conversation so far</div>
      {d.history.map((m, i) => (
        <div key={i} className="row">
          <button
            className="nodrag role"
            title="Toggle role"
            onClick={() => setHist(d.history.map((x, j) => (j === i ? { ...x, role: x.role === 'user' ? 'assistant' : 'user' } : x)))}
          >
            {m.role}
          </button>
          <textarea
            className="nodrag nowheel"
            rows={1}
            value={m.content}
            onChange={(e) => setHist(d.history.map((x, j) => (j === i ? { ...x, content: e.target.value } : x)))}
          />
          <button className="nodrag icon" onClick={() => setHist(d.history.filter((_, j) => j !== i))}>
            ×
          </button>
        </div>
      ))}
      <button
        className="nodrag link"
        onClick={() => setHist([...d.history, { role: d.history.at(-1)?.role === 'user' ? 'assistant' : 'user', content: '' }])}
      >
        + add turn
      </button>
      <div className="sub">Next user message</div>
      <textarea
        className="nodrag nowheel prompt"
        rows={3}
        placeholder="Follow-up message; {variables} allowed"
        value={d.template}
        onChange={(e) => update(id, { template: e.target.value })}
      />
      <SettingsEditor value={d.settings} onChange={(settings) => update(id, { settings })} />
      <ResultsFooter id={id} />
    </Shell>
  );
}

export function SplitNode({ id, data }: NodeProps) {
  const d = data as unknown as SplitData;
  const update = useStore((s) => s.updateData);
  return (
    <Shell id={id} kind="split" label={d.label} data={data} input width={240}>
      <label className="nodrag field">
        split each response into
        <select value={d.spec.mode} onChange={(e) => update(id, { spec: { ...d.spec, mode: e.target.value } })}>
          <option value="list_items">list items</option>
          <option value="lines">lines</option>
          <option value="sentences">sentences</option>
          <option value="code_blocks">code blocks</option>
          <option value="regex">regex separator</option>
        </select>
      </label>
      {d.spec.mode === 'regex' && (
        <input className="nodrag" placeholder="separator regex, e.g. ;\s*" value={d.spec.pattern} onChange={(e) => update(id, { spec: { ...d.spec, pattern: e.target.value } })} />
      )}
      <ResultsFooter id={id} />
    </Shell>
  );
}
