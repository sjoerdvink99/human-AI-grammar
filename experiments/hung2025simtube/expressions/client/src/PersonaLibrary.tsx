import { useEffect, useState } from 'react';
import { api, type Persona } from './api.ts';
import { colorFor } from './CommentTree.tsx';

/** personas: artifact language* — the library every simulation draws viewers from. */
export function PersonaLibrary() {
  const [list, setList] = useState<Persona[]>([]);
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState('');
  const [filter, setFilter] = useState('');
  useEffect(() => {
    api.personas().then(setList);
  }, []);

  const update = (i: number, p: Partial<Persona>) => {
    setList(list.map((x, k) => (k === i ? { ...x, ...p } : x)));
    setDirty(true);
  };
  const save = async () => {
    try {
      setList(await api.savePersonas(list));
      setDirty(false);
      setMsg('Saved. New simulations use this library.');
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  const shown = list.map((p, i) => ({ p, i })).filter(({ p }) => (p.name + p.description).toLowerCase().includes(filter.toLowerCase()));

  return (
    <div className="card persona-lib">
      <div className="lib-header">
        <div>
          <h1>Persona library</h1>
          <p className="muted">
            {list.length} viewer personas. Each simulation scores every persona against the video's keywords and lets the best matches comment.
          </p>
        </div>
        <div className="lib-actions">
          <input placeholder="Filter…" value={filter} onChange={(e) => setFilter(e.target.value)} />
          <button
            className="ghost"
            onClick={() => {
              setList([{ id: `u${Date.now().toString(36)}`, name: 'NewViewer', description: '' }, ...list]);
              setDirty(true);
            }}
          >
            + Add persona
          </button>
          <button className="ghost" onClick={async () => { if (confirm('Replace the library with the default personas?')) { setList(await api.resetPersonas()); setDirty(false); } }}>
            Reset to defaults
          </button>
          <button className="primary" disabled={!dirty} onClick={save}>Save</button>
        </div>
      </div>
      {msg && <div className="ok small">{msg}</div>}
      <div className="persona-grid">
        {shown.map(({ p, i }) => (
          <div key={p.id} className="persona-card">
            <div className="persona-head">
              <div className="avatar" style={{ background: colorFor(p.name) }}>{p.name[0]?.toUpperCase()}</div>
              <input value={p.name} onChange={(e) => update(i, { name: e.target.value.replace(/\s+/g, '') })} />
              <button className="link danger" onClick={() => { setList(list.filter((_, k) => k !== i)); setDirty(true); }}>remove</button>
            </div>
            <textarea rows={4} value={p.description} onChange={(e) => update(i, { description: e.target.value })} placeholder="Who is this viewer? Interests, background, how they comment." />
          </div>
        ))}
      </div>
    </div>
  );
}
