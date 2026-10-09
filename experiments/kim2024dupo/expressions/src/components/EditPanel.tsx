// P6 · [human specify] edit_request + propagation_controls, and P7 · [human select] quick edits.
import { useState } from 'react';
import type { Design, EditRequest, PropagationControls, Rule } from '../types';
import { EDIT_PROPERTIES } from '../engine/edits';
import type { QuickEdit } from '../engine/edits';
import { formatRule } from '../engine/rules';

interface Props {
  artboards: Design[]; // working + branches
  lastEditRule: Rule | null;
  quickEdits: QuickEdit[];
  onApplyEdit: (req: EditRequest, controls: PropagationControls) => string | null;
  onQuickEdit: (q: QuickEdit) => void;
}

export function EditPanel({ artboards, lastEditRule, quickEdits, onApplyEdit, onQuickEdit }: Props) {
  const [req, setReq] = useState<EditRequest>({ target: 'title', property: 'fontSize', value: '20' });
  const [mode, setMode] = useState<PropagationControls['mode']>('scaled');
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const props = EDIT_PROPERTIES[req.target];
  const def = props.find((p) => p.key === req.property) ?? props[0];
  const isChecked = (id: string) => checked[id] ?? true;

  if (!artboards.length) return null;
  return (
    <section className="panel edit-panel">
      <h2><span className="step">6</span> Edit &amp; propagate</h2>
      <div className="edit-row">
        <label>Element
          <select value={req.target} onChange={(e) => {
            const target = e.target.value as EditRequest['target'];
            setReq({ target, property: EDIT_PROPERTIES[target][0].key, value: '' });
          }}>
            {Object.keys(EDIT_PROPERTIES).map((t) => <option key={t}>{t}</option>)}
          </select>
        </label>
        <label>Property
          <select value={def.key} onChange={(e) => setReq({ ...req, property: e.target.value, value: '' })}>
            {props.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
          </select>
        </label>
        <label>Value
          {def.kind === 'select' ? (
            <select value={req.value} onChange={(e) => setReq({ ...req, property: def.key, value: e.target.value })}>
              <option value="">(choose)</option>
              {def.options!.map((o) => <option key={o} value={o}>{o || '(default)'}</option>)}
            </select>
          ) : (
            <input type={def.kind === 'color' ? 'color' : def.kind === 'number' ? 'number' : 'text'} value={req.value}
              onChange={(e) => setReq({ ...req, property: def.key, value: e.target.value })} />
          )}
        </label>
      </div>
      <div className="edit-row">
        <fieldset>
          <legend>Propagate to</legend>
          {artboards.map((a) => (
            <label key={a.id} className="check">
              <input type="checkbox" checked={isChecked(a.id)} onChange={(e) => setChecked({ ...checked, [a.id]: e.target.checked })} />
              {a.label}
            </label>
          ))}
        </fieldset>
        <fieldset>
          <legend>Sizes</legend>
          <label className="check"><input type="radio" checked={mode === 'same'} onChange={() => setMode('same')} /> same value everywhere</label>
          <label className="check"><input type="radio" checked={mode === 'scaled'} onChange={() => setMode('scaled')} /> scale to each device</label>
        </fieldset>
        <button className="primary" onClick={() => {
          const controls: PropagationControls = { mode, artboards: Object.fromEntries(artboards.map((a) => [a.id, isChecked(a.id)])) };
          setError(onApplyEdit({ ...req, property: def.key }, controls));
        }}>Apply edit</button>
      </div>
      {error && <div className="error">{error}</div>}
      {lastEditRule && (
        <div className="quick">
          <div>Edit rule: <code className="code inline">{formatRule(lastEditRule)}</code></div>
          <h3><span className="step">7</span> Quick edits for the target device</h3>
          {quickEdits.length === 0 && <div className="muted">No matching quick edits.</div>}
          <ul>
            {quickEdits.map((q) => (
              <li key={formatRule(q.rule)}>
                <code className="code inline">{formatRule(q.rule)}</code>
                <span className="muted"> {q.reason}</span>
                <button onClick={() => onQuickEdit(q)}>Apply</button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
