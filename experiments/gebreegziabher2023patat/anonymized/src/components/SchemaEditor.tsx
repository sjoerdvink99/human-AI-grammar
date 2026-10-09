import { useState } from 'react';
import type { LabelMapping } from '../core/tools';
import type { HumanLabel, LabelingFunction, Schema } from '../core/types';
import { lfLabel } from '../core/lf';

type Action = { kind: 'keep' } | { kind: 'rename'; to: string } | { kind: 'merge'; into: string } | { kind: 'delete' };

/** Process 7, human modify: r2_1 → r2_2 (and the label mapping that rewrites LFs → r17). */
export function SchemaEditor(p: {
  schema: Schema;
  humanLabels: HumanLabel[];
  selected: LabelingFunction[];
  onCancel: () => void;
  onApply: (s: Schema, mapping: LabelMapping) => void;
}) {
  const [name, setName] = useState(p.schema.name);
  const [description, setDescription] = useState(p.schema.description);
  const [actions, setActions] = useState<Record<string, Action>>(Object.fromEntries(p.schema.labels.map((l) => [l, { kind: 'keep' }])));
  const [added, setAdded] = useState('');

  const newLabels: string[] = [];
  const mapping: LabelMapping = {};
  for (const l of p.schema.labels) {
    const a = actions[l];
    if (a.kind === 'keep') { mapping[l] = l; if (!newLabels.includes(l)) newLabels.push(l); }
    if (a.kind === 'rename') { const t = a.to.trim() || l; mapping[l] = t; if (!newLabels.includes(t)) newLabels.push(t); }
    if (a.kind === 'delete') mapping[l] = null;
  }
  for (const l of p.schema.labels) {
    const a = actions[l];
    if (a.kind === 'merge') mapping[l] = newLabels.includes(a.into) ? a.into : null;
  }
  for (const raw of added.split(/[\n,]/)) { const l = raw.trim(); if (l && !newLabels.includes(l)) newLabels.push(l); }

  const count = (l: string) => p.humanLabels.filter((h) => h.label === l).length;
  const lfCount = (l: string) => p.selected.filter((x) => lfLabel(x.code) === l).length;
  const ok = newLabels.length >= 2 && name.trim();

  return (
    <div className="modal-back">
      <div className="modal">
        <h2>Edit label schema</h2>
        <label className="field">Task name<input value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label className="field">Description<textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
        <table className="mini">
          <thead><tr><th>Label</th><th>labelled</th><th>LFs</th><th>Change</th></tr></thead>
          <tbody>
            {p.schema.labels.map((l) => {
              const a = actions[l];
              const set = (x: Action) => setActions({ ...actions, [l]: x });
              return (
                <tr key={l}>
                  <td><span className="pill" data-label={l}>{l}</span></td>
                  <td>{count(l)}</td>
                  <td>{lfCount(l)}</td>
                  <td>
                    <select value={a.kind} onChange={(e) => {
                      const k = e.target.value as Action['kind'];
                      set(k === 'rename' ? { kind: 'rename', to: l } : k === 'merge' ? { kind: 'merge', into: newLabels.find((x) => x !== l) ?? '' } : { kind: k } as Action);
                    }}>
                      <option value="keep">keep</option>
                      <option value="rename">rename to…</option>
                      <option value="merge">merge into…</option>
                      <option value="delete">delete</option>
                    </select>
                    {a.kind === 'rename' && <input value={a.to} onChange={(e) => set({ kind: 'rename', to: e.target.value })} style={{ width: 120 }} />}
                    {a.kind === 'merge' && (
                      <select value={a.into} onChange={(e) => set({ kind: 'merge', into: e.target.value })}>
                        {newLabels.filter((x) => x !== l).map((x) => <option key={x}>{x}</option>)}
                      </select>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <label className="field">Add labels (one per line)<textarea rows={2} value={added} onChange={(e) => setAdded(e.target.value)} /></label>
        <p className="small">New labels: {newLabels.map((l) => <span key={l} className="tag">{l}</span>)}</p>
        <p className="small muted">
          Applying remaps your labels and labeling functions to the new schema, regenerates and reselects LFs, retrains the label model and relabels every row.
          Deleted labels drop their labelled rows and LFs.
        </p>
        <div className="row gap">
          <button className="primary" disabled={!ok} onClick={() => p.onApply({ ...p.schema, name: name.trim(), description: description.trim(), labels: newLabels }, mapping)}>Apply &amp; retrain</button>
          <button className="ghost" onClick={p.onCancel}>Cancel</button>
        </div>
      </div>
    </div>
  );
}
