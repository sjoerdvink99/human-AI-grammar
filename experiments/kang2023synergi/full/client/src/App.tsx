import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api';
import type { Clip, DragPayload, OutlineNode, PaperSummary, Reference, RunSummary, ThreadNode, ThreadRun } from './types';
import { PdfReader } from './components/PdfReader';
import { ClipsPanel } from './components/ClipsPanel';
import { ThreadsPanel } from './components/ThreadsPanel';
import { OutlineEditor } from './components/OutlineEditor';
import { ReferencesPanel } from './components/ReferencesPanel';
import { contextToOutline, deriveReferences, threadToOutline } from './lib/outline';

function findThread(n: ThreadNode, id: string): ThreadNode | null {
  if (n.id === id) return n;
  for (const c of n.children) {
    const f = findThread(c, id);
    if (f) return f;
  }
  return null;
}

export function App() {
  const [papers, setPapers] = useState<PaperSummary[]>([]);
  const [paperId, setPaperId] = useState<string | null>(null);
  const [clips, setClips] = useState<Clip[]>([]); // saved_clips
  const [selectedClips, setSelectedClips] = useState<Set<string>>(new Set()); // selected_clips
  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [run, setRun] = useState<ThreadRun | null>(null); // thread_hierarchy_2 lives in run.hierarchy
  const [runCache, setRunCache] = useState<Record<string, ThreadRun>>({});
  const [outline, setOutline] = useState<OutlineNode | null>(null); // outline
  const [toast, setToast] = useState<{ msg: string; kind: 'error' | 'info' } | null>(null);
  const [tab, setTab] = useState<'outline' | 'references'>('outline');
  const saveTimer = useRef<number | undefined>(undefined);

  const notify = useCallback((msg: string, kind: 'error' | 'info' = 'info') => {
    setToast({ msg, kind });
    window.setTimeout(() => setToast((t) => (t?.msg === msg ? null : t)), 6000);
  }, []);

  useEffect(() => {
    api.state().then((s) => {
      setPapers(s.papers);
      setClips(s.clips);
      setRuns(s.runs);
      setOutline(s.outline);
      if (s.papers.length) setPaperId(s.papers[s.papers.length - 1].id);
      if (s.runs.length) loadRun(s.runs[0].id);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadRun = useCallback(async (id: string) => {
    const r = await api.getRun(id);
    setRun(r);
    if (r.status === 'done') setRunCache((c) => ({ ...c, [r.id]: r }));
    if (r.status === 'running') follow(r.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Stream progress of a running generation (the ~ step is shown as it happens).
  function follow(id: string) {
    const es = new EventSource(`/api/runs/${id}/events`);
    es.onmessage = (ev) => {
      const d = JSON.parse(ev.data);
      setRun((r) => (r && r.id === id ? { ...r, status: d.status, stage: d.stage, error: d.error, log: d.log ? [...r.log, d.log] : r.log } : r));
      setRuns((rs) => rs.map((r) => (r.id === id ? { ...r, status: d.status, stage: d.stage } : r)));
      if (d.status !== 'running') {
        es.close();
        api.getRun(id).then((full) => {
          setRunCache((c) => ({ ...c, [id]: full }));
          setRun((r) => (r && r.id === id ? full : r));
          if (full.status === 'done') notify('Research threads ready.');
          else notify(`Generation failed: ${full.error}`, 'error');
        });
      }
    };
  }

  async function generate() {
    try {
      const { id } = await api.startRun([...selectedClips]);
      const r: ThreadRun = { id, createdAt: Date.now(), clipIds: [...selectedClips], status: 'running', stage: 'seed_references', log: [] };
      setRuns((rs) => [r, ...rs]);
      setRun(r);
      follow(id);
    } catch (e) {
      notify((e as Error).message, 'error');
    }
  }

  // Every outline change is a new version; persist it and the references recompute from it.
  const changeOutline = useCallback((o: OutlineNode) => {
    setOutline(o);
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => api.saveOutline(o), 300);
  }, []);

  const references: Reference[] = useMemo(() => (outline ? deriveReferences(outline) : []), [outline]);

  const resolvePayload = useCallback(
    (p: DragPayload): OutlineNode[] => {
      if (p.type === 'outline') return [];
      const r = runCache[p.runId] || (run?.id === p.runId ? run : null);
      if (!r?.hierarchy) return [];
      if (p.type === 'thread') {
        const t = findThread(r.hierarchy, p.threadId);
        return t ? [threadToOutline(t, r)] : [];
      }
      const c = r.contexts?.[p.contextId];
      return c ? [contextToOutline(c)] : [];
    },
    [runCache, run],
  );

  function openPaper(p: PaperSummary) {
    setPapers((ps) => (ps.some((x) => x.id === p.id) ? ps : [...ps, p]));
    setPaperId(p.id);
  }

  const running = runs.some((r) => r.status === 'running');
  const clipsById = useMemo(() => new Map(clips.map((c) => [c.id, c])), [clips]);

  return (
    <div className="app">
      <header className="topbar">
        <h1>System X</h1>
        <span className="muted">Read → clip → generate research threads → curate an outline → explore references</span>
      </header>
      <main className="columns">
        <PdfReader
          papers={papers}
          paperId={paperId}
          clips={clips}
          onOpenPaper={openPaper}
          onClipSaved={(c) => {
            setClips((cs) => [c, ...cs]);
            setSelectedClips((s) => new Set(s).add(c.id));
          }}
          notify={notify}
        />
        <section className="panel editor">
          <header className="panel-head">
            <h2>Outline Editor</h2>
          </header>
          <div className="panel-body">
            <ClipsPanel
              clips={clips}
              selected={selectedClips}
              running={running}
              onToggle={(id) =>
                setSelectedClips((s) => {
                  const n = new Set(s);
                  n.has(id) ? n.delete(id) : n.add(id);
                  return n;
                })
              }
              onDelete={async (id) => {
                await api.deleteClip(id);
                setClips((cs) => cs.filter((c) => c.id !== id));
                setSelectedClips((s) => {
                  const n = new Set(s);
                  n.delete(id);
                  return n;
                });
              }}
              onGenerate={generate}
              onShowInReader={(c) => setPaperId(c.paperId)}
            />
            <div className="tabs">
              <button className={tab === 'outline' ? 'on' : ''} onClick={() => setTab('outline')}>
                Outline
              </button>
              <button className={tab === 'references' ? 'on' : ''} onClick={() => setTab('references')}>
                References ({references.length})
              </button>
            </div>
            {outline && tab === 'outline' && <OutlineEditor outline={outline} onChange={changeOutline} resolvePayload={resolvePayload} />}
            {tab === 'references' && (
              <ReferencesPanel
                references={references}
                onOpen={async (r) => {
                  try {
                    openPaper(await api.openReference({ work: r.work, raw: r.raw }));
                    notify(`Opened "${r.title.slice(0, 60)}" in the reader.`);
                  } catch (e) {
                    notify((e as Error).message, 'error');
                  }
                }}
              />
            )}
          </div>
        </section>
        <ThreadsPanel
          runs={runs}
          run={run}
          clipsById={clipsById}
          onSelectRun={loadRun}
          onDeleteRun={async (id) => {
            await api.deleteRun(id);
            const rest = runs.filter((r) => r.id !== id);
            setRuns(rest);
            if (rest.length) loadRun(rest[0].id);
            else setRun(null);
          }}
          onAddToOutline={(p) => outline && changeOutline({ ...outline, children: [...outline.children, ...resolvePayload(p)] })}
        />
      </main>
      {toast && (
        <div className={`toast ${toast.kind}`} onClick={() => setToast(null)}>
          {toast.msg}
        </div>
      )}
    </div>
  );
}
