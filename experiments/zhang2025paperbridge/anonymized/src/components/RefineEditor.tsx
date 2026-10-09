// Processes 3 and 5: r11_1 (or r14_1) → [human modify] → r11_2 → [human specify] r12 → [model_1 modify]~ → r11 (loop).
import { useEffect, useState } from 'react';
import { api } from '../api.ts';
import { currentOf, pushVersion, type Versioned } from '../state.ts';
import type { Refinement } from '../../shared/types.ts';
import { Status, useTask } from './common.tsx';

export interface FieldDef {
  name: string;
  label: string;
  kind: 'line' | 'text' | 'list';
}

interface Props<T extends object> {
  kind: 'idea' | 'concept';
  value: Versioned<T>;
  fields: FieldDef[];
  onChange: (v: Versioned<T>) => void;
}

export function RefineEditor<T extends object>({ kind, value, fields, onChange }: Props<T>) {
  const current = currentOf(value)!;
  const [draft, setDraft] = useState<T>(current);
  const [refinement, setRefinement] = useState<Refinement>({ target: 'whole', direction: '', keep: [] });
  const [proposal, setProposal] = useState<T | null>(null);
  const task = useTask();

  useEffect(() => setDraft(current), [value.current, value.versions.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = JSON.stringify(draft) !== JSON.stringify(current);
  const rec = draft as Record<string, unknown>;

  function setField(name: string, v: unknown) {
    setDraft({ ...draft, [name]: v } as T);
  }

  // [human modify]: commit the direct edit as a new version (r_2)
  function saveEdit(): Versioned<T> {
    const next = pushVersion(value, draft, 'human');
    onChange(next);
    return next;
  }

  // [human specify] r12 + [model_1 modify]~
  async function refine() {
    if (dirty) saveEdit();
    const out = await task.run(`Refining ${kind} (model_1 modify)…`, () =>
      api<{ artifact: T }>(`refine/${kind}`, { artifact: draft, refinement }),
    );
    if (out) setProposal(out.artifact);
  }

  function accept() {
    if (!proposal) return;
    onChange(pushVersion(value, proposal, 'model-refine'));
    setProposal(null);
  }

  return (
    <div className="refine">
      <div className="refine-main">
        <div className="fields">
          {fields.map((f) => (
            <label key={f.name}>
              {f.label}
              {f.kind === 'line' && <input value={String(rec[f.name] ?? '')} onChange={(e) => setField(f.name, e.target.value)} />}
              {f.kind === 'text' && <textarea rows={4} value={String(rec[f.name] ?? '')} onChange={(e) => setField(f.name, e.target.value)} />}
              {f.kind === 'list' && (
                <textarea
                  rows={4}
                  value={((rec[f.name] as string[]) ?? []).join('\n')}
                  onChange={(e) => setField(f.name, e.target.value.split('\n'))}
                  onBlur={(e) => setField(f.name, e.target.value.split('\n').map((s) => s.trim()).filter(Boolean))}
                />
              )}
            </label>
          ))}
          <div className="row">
            <button disabled={!dirty} onClick={saveEdit}>Save my edits</button>
            <button disabled={!dirty} onClick={() => setDraft(current)}>Undo edits</button>
          </div>
        </div>

        <div className="refine-form">
          <h4>Ask the model to refine <span className="tag">r12 instruction</span></h4>
          <label>
            Focus
            <select value={refinement.target} onChange={(e) => setRefinement({ ...refinement, target: e.target.value })}>
              <option value="whole">whole {kind}</option>
              {fields.map((f) => (
                <option key={f.name} value={f.name}>{f.label}</option>
              ))}
            </select>
          </label>
          <label>
            Direction
            <textarea
              rows={3}
              value={refinement.direction}
              placeholder="e.g. make it more playful and cheaper to run"
              onChange={(e) => setRefinement({ ...refinement, direction: e.target.value })}
            />
          </label>
          <fieldset>
            <legend>Keep unchanged</legend>
            {fields.map((f) => (
              <label key={f.name} className="inline">
                <input
                  type="checkbox"
                  checked={refinement.keep.includes(f.name)}
                  onChange={(e) =>
                    setRefinement({
                      ...refinement,
                      keep: e.target.checked ? [...refinement.keep, f.name] : refinement.keep.filter((k) => k !== f.name),
                    })
                  }
                />
                {f.label}
              </label>
            ))}
          </fieldset>
          <button className="primary" disabled={!refinement.direction.trim() || !!task.busy} onClick={refine}>
            {value.versions.some((v) => v.origin === 'model-refine') ? 'Refine again' : 'Refine'}
          </button>
          <Status busy={task.busy} error={task.error} />
        </div>
      </div>

      {proposal && (
        <div className="proposal">
          <h4>Proposed revision — review before accepting</h4>
          {fields.map((f) => {
            const before = (draft as Record<string, unknown>)[f.name];
            const after = (proposal as Record<string, unknown>)[f.name];
            const changed = JSON.stringify(before) !== JSON.stringify(after);
            return (
              <div key={f.name} className={changed ? 'diff changed' : 'diff'}>
                <strong>{f.label}</strong>
                <span>{Array.isArray(after) ? after.join(' · ') : String(after)}</span>
              </div>
            );
          })}
          <div className="row">
            <button className="primary" onClick={accept}>Accept</button>
            <button onClick={() => setProposal(null)}>Discard</button>
            <button onClick={refine} disabled={!!task.busy}>Regenerate</button>
          </div>
        </div>
      )}

      <details className="history">
        <summary>Version history ({value.versions.length})</summary>
        <ol>
          {value.versions.map((v, i) => (
            <li key={i} className={i === value.current ? 'current' : ''}>
              <span className="tag">{v.origin}</span> {String((v.value as Record<string, unknown>).title ?? '')}{' '}
              {i !== value.current && <button onClick={() => onChange({ ...value, current: i })}>Restore</button>}
            </li>
          ))}
        </ol>
      </details>
    </div>
  );
}
