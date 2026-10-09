import { useEffect, useState } from 'react';
import type { ConversationDesign, DesignDraft } from '../shared/types.ts';
import { api } from './api.ts';
import { emptyDraft, exampleDraft } from './draft.ts';
import AnalyticsView from './components/AnalyticsView.tsx';
import DesignStudio from './components/DesignStudio.tsx';
import ReviewView from './components/ReviewView.tsx';
import RunView from './components/RunView.tsx';

type Tab = 'design' | 'run' | 'review' | 'analytics';
const TABS: { id: Tab; label: string }[] = [
  { id: 'design', label: '1 · Design' },
  { id: 'run', label: '2 · Run' },
  { id: 'review', label: '3 · Test & review' },
  { id: 'analytics', label: '4 · Analytics' },
];

const load = <T,>(k: string, d: T): T => {
  try {
    const v = localStorage.getItem(k);
    return v ? (JSON.parse(v) as T) : d;
  } catch {
    return d;
  }
};

export default function App() {
  // URL shortcuts: ?example loads the example design, ?tab=run opens a tab.
  const params = new URLSearchParams(window.location.search);
  const [tab, setTab] = useState<Tab>((params.get('tab') as Tab) || load('sx.tab', 'design'));
  const [draft, setDraft] = useState<DesignDraft>(params.has('example') ? exampleDraft() : load('sx.draft', emptyDraft()));
  const [designs, setDesigns] = useState<{ id: string; name: string; version: number }[]>([]);
  const [designId, setDesignId] = useState<string | null>(params.get('design') || load('sx.designId', null));
  const [runId, setRunId] = useState<string | null>(params.get('run') || load('sx.runId', null));

  useEffect(() => localStorage.setItem('sx.draft', JSON.stringify(draft)), [draft]);
  useEffect(() => localStorage.setItem('sx.tab', JSON.stringify(tab)), [tab]);
  useEffect(() => localStorage.setItem('sx.designId', JSON.stringify(designId)), [designId]);
  useEffect(() => localStorage.setItem('sx.runId', JSON.stringify(runId)), [runId]);

  const refreshDesigns = () => api<typeof designs>('/designs').then(setDesigns).catch(() => {});
  useEffect(() => {
    refreshDesigns();
  }, []);

  const onCompiled = (d: ConversationDesign) => {
    setDesignId(d.id);
    refreshDesigns();
  };

  return (
    <div className="app">
      <header>
        <div className="brand">
          System&nbsp;X <span>multi-party conversation studio</span>
        </div>
        <nav className="tabs">
          {TABS.map((t) => (
            <button key={t.id} className={tab === t.id ? 'active' : ''} onClick={() => setTab(t.id)}>
              {t.label}
            </button>
          ))}
        </nav>
      </header>
      <main>
        {tab === 'design' && <DesignStudio draft={draft} setDraft={setDraft} onCompiled={onCompiled} />}
        {tab === 'run' && <RunView designs={designs} designId={designId} setDesignId={setDesignId} runId={runId} setRunId={setRunId} />}
        {tab === 'review' && (
          <ReviewView
            designs={designs}
            designId={designId}
            setDesignId={setDesignId}
            onDesignSaved={() => refreshDesigns()}
            openInStudio={(d) => {
              setDraft({ ...d.draft, id: d.id });
              setTab('design');
            }}
          />
        )}
        {tab === 'analytics' && <AnalyticsView currentRunId={runId} />}
      </main>
    </div>
  );
}
