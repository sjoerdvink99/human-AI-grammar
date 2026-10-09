// process 9 (save_request → saved_pipeline) and process 10 (load_request → pipeline)
import { useState } from 'react';
import type { Corpus, SavedPipeline } from '../../shared/types';
import { api } from '../api';
import { runAll } from '../actions';
import { download } from '../pipeline';
import { useStore } from '../store';

interface Listed { id: string; name: string; savedAt: string; nodes: number }

export function Toolbar() {
  const { toSaved, restore, notify, clear, nodes } = useStore();
  const [dialog, setDialog] = useState<'save' | 'load' | null>(null);
  const [name, setName] = useState('my retrieval pipeline');
  const [list, setList] = useState<Listed[]>([]);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const p = toSaved(name.trim() || 'pipeline');
    await api('/api/pipelines', { json: p });
    download(`${p.name.replace(/\s+/g, '_')}.pipeline.json`, JSON.stringify(p, null, 2), 'application/json');
    notify(`Saved “${p.name}” (stored on the server and downloaded)`);
    setDialog(null);
  };

  const openLoad = async () => {
    setDialog('load');
    setList(await api<Listed[]>('/api/pipelines'));
  };

  const doRestore = async (p: SavedPipeline) => {
    let corpus: Corpus | null = null;
    if (p.corpusId) {
      try { corpus = await api<Corpus>(`/api/corpus/${p.corpusId}`); } catch { notify('The pipeline’s corpus is not on this server — upload it in the Corpus component.'); }
    }
    restore(p, corpus ?? useStore.getState().corpus);
    setDialog(null);
    notify(`Restored “${p.name}”. Press “Run pipeline” to recompute results.`);
  };

  return (
    <header className="toolbar">
      <div className="brand">System&nbsp;X <span className="muted">question-driven biomedical document retrieval</span></div>
      <div className="spacer" />
      <button className="btn" disabled={busy || !nodes.length} onClick={async () => { setBusy(true); await runAll(); setBusy(false); }}>
        {busy ? 'Running…' : '▶ Run pipeline'}
      </button>
      <button className="btn secondary" disabled={!nodes.length} onClick={() => setDialog('save')}>Save pipeline</button>
      <button className="btn secondary" onClick={openLoad}>Load pipeline</button>
      <button className="btn secondary" onClick={() => confirm('Remove all components?') && clear()}>Clear</button>

      {dialog && (
        <div className="modal-bg" onClick={() => setDialog(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            {dialog === 'save' ? (
              <form onSubmit={(e) => { e.preventDefault(); save().catch((err) => notify(err.message)); }}>
                <h3>Save pipeline</h3>
                <p className="muted">Stores the components, their links, layout and input settings.</p>
                <input autoFocus value={name} onChange={(e) => setName(e.target.value)} />
                <div className="row"><button className="btn">Save</button><button type="button" className="btn secondary" onClick={() => setDialog(null)}>Cancel</button></div>
              </form>
            ) : (
              <div>
                <h3>Load pipeline</h3>
                {list.length === 0 && <p className="muted">No pipelines saved on this server yet.</p>}
                <ul className="plist">
                  {list.map((p) => (
                    <li key={p.id}>
                      <button className="link" onClick={async () => doRestore(await api<SavedPipeline>(`/api/pipelines/${p.id}`)).catch((e) => notify(e.message))}>{p.name}</button>
                      <span className="muted"> · {p.nodes} components · {new Date(p.savedAt).toLocaleString()}</span>
                    </li>
                  ))}
                </ul>
                <label className="btn secondary">Load from file…
                  <input type="file" accept=".json,application/json" hidden onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    try {
                      const p = JSON.parse(await f.text());
                      if (p?.version !== 1 || !Array.isArray(p.nodes)) throw new Error('not a saved pipeline file');
                      await doRestore(p);
                    } catch (err) { notify((err as Error).message); }
                  }} />
                </label>
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
