import { useCallback, useEffect, useRef, useState } from 'react';
import type { PageSummary, SpacePage } from '../../../shared/types';
import { api, useJob } from '../api';
import { Progress } from '../components';
import PagesPanel from './PagesPanel';
import AskPanel from './AskPanel';
import BoardsPanel from './BoardsPanel';

export type SpaceTab = 'pages' | 'ask' | 'boards';

export default function SpaceView() {
  const [pages, setPages] = useState<SpacePage[]>([]);
  const [summaries, setSummaries] = useState<PageSummary[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  /** selected_pages: human selection over space_pages (process 4) */
  const [selectedPageIds, setSelectedPageIds] = useState<string[]>([]);
  const [tab, setTab] = useState<SpaceTab>('pages');
  const fileRef = useRef<HTMLInputElement>(null);
  const summarize = useJob<PageSummary[]>();

  const load = useCallback(async () => {
    const d = await api<{ pages: SpacePage[]; summaries: PageSummary[] }>('/api/space/pages');
    setPages(d.pages);
    setSummaries(d.summaries);
    setActiveId((a) => a ?? d.pages[0]?.id ?? null);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    const form = new FormData();
    [...files].forEach((f) => form.append('files', f));
    await api('/api/space/upload', { form });
    load();
  };

  // Process 1: summarize pages (model_1 compose)
  const runSummaries = async (force = false, pageIds?: string[]) => {
    const r = await summarize.run('/api/space/summaries', { force, pageIds });
    if (r) setSummaries(r);
  };

  const toggle = (id: string) => setSelectedPageIds((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const stale = pages.filter((p) => !summaries.some((s) => s.pageId === p.id));

  return (
    <div className="space">
      <aside className="sidebar">
        <div className="sidebar-head">
          <h2>Space pages</h2>
          <span className="muted">{pages.length}</span>
        </div>
        <div className="row wrap">
          <button onClick={() => { setActiveId(null); setTab('pages'); }}>+ New page</button>
          <button onClick={() => fileRef.current?.click()}>Import files</button>
          <input ref={fileRef} type="file" multiple accept=".md,.txt,.html,.htm" hidden onChange={(e) => upload(e.target.files)} />
          {!pages.length && <button onClick={async () => { await api('/api/space/sample', { body: {} }); load(); }}>Load sample space</button>}
        </div>
        <div className="row wrap">
          <button className="primary" disabled={summarize.running || !pages.length} onClick={() => runSummaries(false)}>
            {stale.length ? `Summarize ${stale.length} page${stale.length > 1 ? 's' : ''}` : 'Summaries up to date'}
          </button>
          {!!summaries.length && <button disabled={summarize.running} onClick={() => runSummaries(true)}>Regenerate all</button>}
        </div>
        <Progress {...summarize} />
        <div className="selection-bar">
          <span>{selectedPageIds.length} selected</span>
          <button className="link" onClick={() => setSelectedPageIds(pages.map((p) => p.id))}>all</button>
          <button className="link" onClick={() => setSelectedPageIds([])}>none</button>
        </div>
        <ul className="page-list">
          {pages.map((p) => {
            const s = summaries.find((x) => x.pageId === p.id);
            return (
              <li key={p.id} className={p.id === activeId ? 'active' : ''}>
                <input type="checkbox" aria-label={`Select ${p.title}`} checked={selectedPageIds.includes(p.id)} onChange={() => toggle(p.id)} />
                <button className="page-link" onClick={() => { setActiveId(p.id); setTab('pages'); }}>
                  <span className="page-title">{p.title}</span>
                  {s && <span className="page-summary">{s.summary}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      </aside>
      <section className="content">
        <nav className="subtabs">
          {(['pages', 'ask', 'boards'] as SpaceTab[]).map((t) => (
            <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
              {t === 'pages' ? 'Page' : t === 'ask' ? 'Ask the space' : 'Insight whiteboards'}
            </button>
          ))}
        </nav>
        {tab === 'pages' && (
          <PagesPanel
            page={pages.find((p) => p.id === activeId) ?? null}
            summary={summaries.find((s) => s.pageId === activeId) ?? null}
            onSaved={(p) => { setActiveId(p.id); load(); }}
            onDeleted={() => { setActiveId(null); load(); }}
            onSummarize={(id) => runSummaries(true, [id])}
            summarizing={summarize.running}
          />
        )}
        {tab === 'ask' && <AskPanel pages={pages} openPage={(id) => { setActiveId(id); setTab('pages'); }} />}
        {tab === 'boards' && <BoardsPanel pages={pages} selectedPageIds={selectedPageIds} toggle={toggle} />}
      </section>
    </div>
  );
}
