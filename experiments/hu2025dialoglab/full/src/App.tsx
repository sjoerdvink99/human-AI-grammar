import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from './api';
import { AuthorView } from './authoring/AuthorView';
import { composeConversationDesign } from './authoring/compose';
import { SimulationView } from './simulation/SimulationView';
import { VerifyView } from './analytics/VerifyView';
import { RetestView } from './analytics/RetestView';
import { demoDraft, emptyDraft } from './seed';
import type { ConversationDesign, DesignDraft, SavedRun } from './types';

type Tab = 'author' | 'simulate' | 'verify' | 'retest';
const DRAFT_KEY = 'systemx.draft';

function draftOf(d: ConversationDesign): DesignDraft {
  const { id, title, selectedAvatarIds, selectedContentIds, participants, parties, scenes, flow, customContent } = d;
  return { id, title, selectedAvatarIds, selectedContentIds, participants, parties, scenes, flow, customContent };
}

export default function App() {
  const [tab, setTab] = useState<Tab>('author');
  const [draft, setDraftState] = useState<DesignDraft>(() => {
    try {
      const s = localStorage.getItem(DRAFT_KEY);
      if (s) return JSON.parse(s);
    } catch {
      /* ignore */
    }
    return demoDraft();
  });
  const [designs, setDesigns] = useState<ConversationDesign[]>([]);
  const [runs, setRuns] = useState<SavedRun[]>([]);
  const [error, setError] = useState('');
  const [authorKey, setAuthorKey] = useState(0);

  const setDraft = useCallback((d: DesignDraft) => {
    setDraftState(d);
    localStorage.setItem(DRAFT_KEY, JSON.stringify(d));
  }, []);

  const refresh = useCallback(() => {
    api.listDesigns().then(setDesigns).catch((e) => setError(`Backend not reachable: ${e.message}`));
    api.listRuns().then(setRuns).catch(() => {});
  }, []);
  useEffect(refresh, [refresh]);

  const compiled = designs.find((d) => d.id === draft.id) ?? null;
  const dirty = useMemo(() => !compiled || JSON.stringify(draftOf(compiled)) !== JSON.stringify(draft), [compiled, draft]);

  const onCompile = async () => {
    const d = composeConversationDesign(draft, compiled?.version ?? 0);
    const saved = await api.saveDesign(d);
    setDesigns((ds) => [...ds.filter((x) => x.id !== saved.id), saved]);
  };

  const load = (id: string) => {
    if (id === '__new') setDraft(emptyDraft());
    else if (id === '__demo') setDraft(demoDraft());
    else {
      const d = designs.find((x) => x.id === id);
      if (d) setDraft(draftOf(d));
    }
    setAuthorKey((k) => k + 1);
    setTab('author');
  };

  return (
    <div className="app">
      <header>
        <div className="brand">System X · conversation design toolkit</div>
        <input className="title" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
        <select value="" onChange={(e) => load(e.target.value)}>
          <option value="">Open…</option>
          <option value="__new">New empty design</option>
          <option value="__demo">Example: product launch meeting</option>
          {designs.map((d) => (
            <option key={d.id} value={d.id}>
              {d.title} (v{d.version})
            </option>
          ))}
        </select>
        <nav className="tabs main-tabs">
          {(
            [
              ['author', '1 · Author'],
              ['simulate', '2 · Simulate'],
              ['verify', '3 · Verify'],
              ['retest', '4 · Revise & retest'],
            ] as [Tab, string][]
          ).map(([t, label]) => (
            <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>
              {label}
            </button>
          ))}
        </nav>
        {compiled && dirty && tab !== 'author' && <span className="warn-pill">Draft has unsaved changes — simulating v{compiled.version}</span>}
      </header>
      {error && <div className="error banner">{error}</div>}
      <main>
        {tab === 'author' && <AuthorView key={authorKey} draft={draft} setDraft={setDraft} compiled={compiled} onCompile={onCompile} dirty={dirty} />}
        {tab === 'simulate' && <SimulationView design={compiled} onRunSaved={(r) => setRuns((rs) => [...rs, r])} />}
        {tab === 'verify' && (
          <VerifyView
            runs={runs}
            onRefresh={refresh}
            onDeleteRun={(id) => api.deleteRun(id).then(() => setRuns((rs) => rs.filter((r) => r.id !== id)))}
          />
        )}
        {tab === 'retest' && <RetestView design={compiled} runs={runs} onRunSaved={(r) => setRuns((rs) => [...rs, r])} onRevise={() => setTab('author')} />}
      </main>
    </div>
  );
}
