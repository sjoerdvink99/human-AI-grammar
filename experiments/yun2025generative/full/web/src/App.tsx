import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, type PublicSpace, type SpaceListItem } from './api';
import DocumentsView from './components/DocumentsView';
import AskView from './components/AskView';
import InsightsView from './components/InsightsView';
import PainPointsView from './components/PainPointsView';
import PageReader from './components/PageReader';

type Tab = 'documents' | 'ask' | 'insights' | 'painpoints';

interface Ctx {
  space: PublicSpace;
  refresh: () => Promise<void>;
  openPage: (pageId: string, excerpt?: string) => void;
  run: (f: () => Promise<unknown>) => Promise<void>;
}
const SpaceCtx = createContext<Ctx>(null as unknown as Ctx);
export const useSpace = () => useContext(SpaceCtx);

export default function App() {
  const [spaces, setSpaces] = useState<SpaceListItem[]>([]);
  const [spaceId, setSpaceId] = useState<string | null>(() => localStorage.getItem('spaceId'));
  const [space, setSpace] = useState<PublicSpace | null>(null);
  const [tab, setTab] = useState<Tab>('documents');
  const [reader, setReader] = useState<{ pageId: string; excerpt?: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [embedder, setEmbedder] = useState('');

  const loadSpaces = useCallback(async () => {
    const list = await api.spaces();
    setSpaces(list);
    return list;
  }, []);

  useEffect(() => {
    loadSpaces().then(async (list) => {
      if (!list.length) {
        const s = await api.createSpace('My first space');
        await loadSpaces();
        setSpaceId(s.id);
      } else if (!spaceId || !list.some((s) => s.id === spaceId)) setSpaceId(list[0].id);
    });
    const t = setInterval(() => api.status().then((s) => setEmbedder(s.embeddingProvider)).catch(() => {}), 5000);
    api.status().then((s) => setEmbedder(s.embeddingProvider)).catch(() => {});
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const refresh = useCallback(async () => {
    if (!spaceId) return;
    try {
      setSpace(await api.space(spaceId));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [spaceId]);

  useEffect(() => {
    if (spaceId) localStorage.setItem('spaceId', spaceId);
    setSpace(null);
    void refresh();
  }, [spaceId, refresh]);

  // Poll faster while any generative step is running.
  const busy = !!space && (
    space.pages.some((p) => p.summaryStatus === 'running' || p.summaryStatus === 'pending' || p.chunks.some((c) => !c.indexed)) ||
    space.chat.some((m) => m.status === 'running') ||
    space.reviewSets.some((r) => r.status === 'running') ||
    space.widgets.some((w) => w.status === 'running' || (w.kind === 'insights' && w.followups.some((f) => f.status === 'running'))));
  useEffect(() => {
    const t = setInterval(refresh, busy ? 1200 : 6000);
    return () => clearInterval(t);
  }, [refresh, busy]);

  const run = useCallback(async (f: () => Promise<unknown>) => {
    setError(null);
    try {
      await f();
    } catch (e) {
      setError((e as Error).message);
    }
    await refresh();
  }, [refresh]);

  const newSpace = async () => {
    const name = prompt('Name of the new space', 'Untitled space');
    if (!name) return;
    const s = await api.createSpace(name);
    await loadSpaces();
    setSpaceId(s.id);
  };

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">System X</div>
        <div className="sidebar-label">Spaces</div>
        {spaces.map((s) => (
          <button key={s.id} className={`space-item ${s.id === spaceId ? 'active' : ''}`} onClick={() => setSpaceId(s.id)}>
            <span>{s.name}</span>
          </button>
        ))}
        <button className="ghost" onClick={newSpace}>+ New space</button>
        <div className="sidebar-foot">
          <div>model_1: Claude (CLI)</div>
          <div>model_2: {embedder || '…'}</div>
        </div>
      </aside>
      <main className="main">
        {space ? (
          <SpaceCtx.Provider value={{ space, refresh, run, openPage: (pageId, excerpt) => setReader({ pageId, excerpt }) }}>
            <header className="space-header">
              <h1
                title="Click to rename"
                onClick={async () => {
                  const n = prompt('Rename space', space.name);
                  if (n) { await api.renameSpace(space.id, n); await loadSpaces(); await refresh(); }
                }}
              >{space.name}</h1>
              <nav className="tabs">
                {([
                  ['documents', `Documents (${space.pages.length})`],
                  ['ask', 'Ask'],
                  ['insights', `Insights (${space.widgets.filter((w) => w.kind === 'insights').length})`],
                  ['painpoints', `Pain points (${space.widgets.filter((w) => w.kind === 'painpoints').length})`],
                ] as [Tab, string][]).map(([t, label]) => (
                  <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>{label}</button>
                ))}
              </nav>
              <button className="ghost danger small" onClick={async () => {
                if (!confirm(`Delete space "${space.name}" and everything in it?`)) return;
                await api.deleteSpace(space.id);
                const list = await loadSpaces();
                setSpaceId(list[0]?.id ?? null);
              }}>Delete space</button>
            </header>
            {error && <div className="error-banner" onClick={() => setError(null)}>{error} ✕</div>}
            <section className="content">
              {tab === 'documents' && <DocumentsView />}
              {tab === 'ask' && <AskView />}
              {tab === 'insights' && <InsightsView />}
              {tab === 'painpoints' && <PainPointsView />}
            </section>
            {reader && <PageReader pageId={reader.pageId} excerpt={reader.excerpt} onClose={() => setReader(null)} />}
          </SpaceCtx.Provider>
        ) : (
          <div className="empty">Loading…</div>
        )}
      </main>
    </div>
  );
}
