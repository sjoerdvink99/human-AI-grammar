// codebook — process 1 ([human generate]) and process 7 ([human modify]: rename, merge, delete, split).
import { useState } from 'react';
import { api } from './api';
import type { AppState, Code } from './types';
import type { Run } from './App';
import { PatternText } from './PatternText';

type Dialog = { kind: 'rename' | 'merge' | 'split' | 'delete'; code: Code } | null;

export function CodebookPanel({ state, run, activeCodeId, setActiveCodeId, busy }: {
  state: AppState; run: Run; activeCodeId: string | null; setActiveCodeId: (id: string) => void; busy: boolean;
}) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [dialog, setDialog] = useState<Dialog>(null);
  const [showVersions, setShowVersions] = useState(false);

  const counts = (codeId: string) => {
    let pos = 0, neg = 0, rec = 0;
    for (const r of state.reviews) {
      for (const a of r.annotations) if (a.codeId === codeId) a.label > 0 ? pos++ : neg++;
      if (r.recommendations.some((x) => x.codeId === codeId)) rec++;
    }
    return { pos, neg, rec };
  };

  const addCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const out = await run('Adding code', () => api('/codes', { name, description }));
    if (out) { setName(''); setDescription(''); }
  };

  return (
    <aside className="panel left">
      <h3>Codebook <span className="muted">v{state.codebook.version}</span></h3>
      <ul className="codes">
        {state.codebook.codes.map((c) => {
          const n = counts(c.id);
          return (
            <li key={c.id} className={c.id === activeCodeId ? 'active' : ''} onClick={() => setActiveCodeId(c.id)}>
              <div className="coderow">
                <span className="swatch" style={{ background: c.color }} />
                <span className="codename" title={c.description}>{c.name}</span>
                <span className="counts" title="positive / negative annotations · recommendations">
                  +{n.pos} −{n.neg}{n.rec ? <> · <i>{n.rec} rec.</i></> : null}
                </span>
              </div>
              {c.id === activeCodeId && (
                <div className="codeactions" onClick={(e) => e.stopPropagation()}>
                  {c.description && <div className="desc">{c.description}</div>}
                  <button onClick={() => setDialog({ kind: 'rename', code: c })}>Rename</button>
                  <button disabled={state.codebook.codes.length < 2} onClick={() => setDialog({ kind: 'merge', code: c })}>Merge…</button>
                  <button onClick={() => setDialog({ kind: 'split', code: c })}>Split…</button>
                  <button className="danger" onClick={() => setDialog({ kind: 'delete', code: c })}>Delete</button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <form className="addcode" onSubmit={addCode}>
        <input placeholder="New code name" value={name} onChange={(e) => setName(e.target.value)} />
        <input placeholder="Description (optional)" value={description} onChange={(e) => setDescription(e.target.value)} />
        <button type="submit" disabled={!name.trim() || busy}>Add code</button>
      </form>
      <p className="hint">Assign codes to items in the centre. Patterns are learned after every {state.retrainEvery} annotations, or when you press “Retrain now”.</p>
      {state.codebookVersions.length > 0 && (
        <div className="versions">
          <button className="link" onClick={() => setShowVersions(!showVersions)}>{showVersions ? 'Hide' : 'Show'} earlier codebook versions ({state.codebookVersions.length})</button>
          {showVersions && (
            <ol>
              {state.codebookVersions.map((v) => <li key={v.version}>v{v.version}: {v.names.join(', ') || '(empty)'}</li>)}
            </ol>
          )}
        </div>
      )}
      {dialog && <CodebookDialog dialog={dialog} state={state} run={run} close={() => setDialog(null)} />}
    </aside>
  );
}

function CodebookDialog({ dialog, state, run, close }: { dialog: NonNullable<Dialog>; state: AppState; run: Run; close: () => void }) {
  const { kind, code } = dialog;
  const [name, setName] = useState(kind === 'rename' ? code.name : '');
  const [description, setDescription] = useState(kind === 'rename' ? code.description : '');
  const others = state.codebook.codes.filter((c) => c.id !== code.id);
  const [target, setTarget] = useState(others[0]?.id ?? '');
  const patterns = state.model.prediction[code.id] || [];
  const [moved, setMoved] = useState<string[]>([]);

  const submit = async () => {
    const body =
      kind === 'rename' ? { op: 'rename', codeId: code.id, name, description }
      : kind === 'merge' ? { op: 'merge', sourceId: code.id, targetId: target }
      : kind === 'delete' ? { op: 'delete', codeId: code.id }
      : { op: 'split', codeId: code.id, newName: name, newDescription: description, movedKeys: moved };
    const out = await run('Revising codebook and relearning patterns', () => api<{ reassigned: unknown[] }>('/codebook', body));
    if (out) close();
  };

  return (
    <div className="modal-backdrop" onClick={close}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        {kind === 'rename' && (<>
          <h3>Rename “{code.name}”</h3>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" />
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Description" />
        </>)}
        {kind === 'merge' && (<>
          <h3>Merge “{code.name}” into…</h3>
          <select value={target} onChange={(e) => setTarget(e.target.value)}>
            {others.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <p className="hint">Annotations and learned patterns of “{code.name}” move to the selected code; patterns are then relearned.</p>
        </>)}
        {kind === 'delete' && (<>
          <h3>Delete “{code.name}”?</h3>
          <p className="hint">Its annotations, evidence and patterns are removed. Other codes are relearned.</p>
        </>)}
        {kind === 'split' && (<>
          <h3>Split “{code.name}”</h3>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name of the new code" />
          <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Description (optional)" />
          <p className="hint">Choose the learned patterns that belong to the new code. Positive annotations matched by the moved patterns move with them.</p>
          {patterns.length === 0 && <p className="muted">No learned patterns yet — the new code starts empty.</p>}
          <ul className="checklist">
            {patterns.map((p) => (
              <li key={p.key}>
                <label>
                  <input type="checkbox" checked={moved.includes(p.key)} onChange={(e) => setMoved(e.target.checked ? [...moved, p.key] : moved.filter((k) => k !== p.key))} />
                  <PatternText pattern={p} />
                </label>
              </li>
            ))}
          </ul>
        </>)}
        <div className="modal-actions">
          <button onClick={close}>Cancel</button>
          <button className={kind === 'delete' ? 'danger' : 'primary'} disabled={(kind === 'split' && !name.trim()) || (kind === 'merge' && !target) || (kind === 'rename' && !name.trim())} onClick={submit}>
            {kind === 'rename' ? 'Save' : kind === 'merge' ? 'Merge' : kind === 'delete' ? 'Delete' : 'Split'}
          </button>
        </div>
      </div>
    </div>
  );
}
