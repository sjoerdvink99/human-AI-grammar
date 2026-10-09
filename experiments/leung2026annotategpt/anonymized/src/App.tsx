import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AIAnnotation, Analysis, DocModel, InkGroup, MarkLabel, NoteRecord, Purpose, Rect, SourceDoc, Stroke } from './types';
import { uid } from './types';
import { translateDoc } from './lib/translate';
import { assignLabel, composeGroups, extractCrop, extractMarkedText, lineRects, matchContext } from './lib/ink';
import { anchorPassages } from './lib/anchor';
import * as api from './lib/api';
import { PageView, type Mode } from './components/PageView';
import { Overview } from './components/Overview';
import { GroupInspector } from './components/GroupInspector';
import { AIInspector } from './components/AIInspector';
import { SAMPLE_NAME, SAMPLE_TEXT } from './sample';

const COMPOSE_IDLE_MS = 900;

export default function App() {
  // process 1
  const [doc, setDoc] = useState<DocModel | null>(null); // r2*, r3, r4*
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [strokes, setStrokes] = useState<Stroke[]>([]); // r5*
  const [groups, setGroups] = useState<InkGroup[]>([]); // r6*
  const [groupPurpose, setGroupPurpose] = useState<Record<string, string>>({});
  // process 2
  const [analysis, setAnalysis] = useState<Analysis | null>(null); // r8, r9*, r10*, r11, r12*, r13*
  const [purposes, setPurposes] = useState<Purpose[]>([]); // r7* (r14 = each purpose's text)
  // process 3 / 4
  const [ai, setAI] = useState<AIAnnotation[]>([]); // r16* -> r21*
  const [selectedAIId, setSelectedAIId] = useState<string | undefined>(); // r18 / r22
  // process 5
  const [notes, setNotes] = useState<NoteRecord[]>([]); // r25 records
  // view
  const [mode, setMode] = useState<Mode>('pen');
  const [zoom, setZoom] = useState(1);
  const [showRejected, setShowRejected] = useState(false);
  const [flash, setFlash] = useState<{ page: number; rect: Rect } | null>(null);
  const [viewport, setViewport] = useState({ top: 0, height: 1 });
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const scroller = useRef<HTMLDivElement>(null);
  const suggestToken = useRef(0);

  // ---------- process 1: [tool translate] r1 -> r2* + r3 + r4* ----------
  const load = useCallback(async (src: SourceDoc) => {
    setLoading(true);
    setLoadError(null);
    try {
      const d = await translateDoc(src);
      setDoc(d);
      if (import.meta.env.DEV) (window as unknown as { __doc: DocModel }).__doc = d; // for e2e checks
      setStrokes([]);
      setGroups([]);
      setGroupPurpose({});
      setAnalysis(null);
      setPurposes([]);
      setAI([]);
      setSelectedAIId(undefined);
      setNotes([]);
      scroller.current?.scrollTo({ top: 0 });
    } catch (e) {
      setLoadError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load({ kind: 'text', name: SAMPLE_NAME, text: SAMPLE_TEXT });
  }, [load]);

  // ---------- process 1: [human generate] r5*, then [tool compose] r5* -> r6* after the pen is idle ----------
  const composeNow = useCallback(() => setGroups(composeGroups(strokes, groupPurpose)), [strokes, groupPurpose]);
  useEffect(() => {
    const t = setTimeout(composeNow, COMPOSE_IDLE_MS);
    return () => clearTimeout(t);
  }, [composeNow]);
  useEffect(() => {
    if (mode === 'select') composeNow();
  }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps

  const addStroke = (s: Stroke) => setStrokes((ss) => [...ss, s]);
  const undoStroke = () => setStrokes((ss) => ss.slice(0, -1));

  // ---------- process 2 ----------
  const requestSuggestions = useCallback(
    async (a: Analysis) => {
      const token = ++suggestToken.current;
      setAnalysis({ ...a, suggestStatus: 'loading', suggestError: undefined });
      try {
        // [model_1 generate]~ r10* + r11 + r9* + r12* + r7* -> r13*
        const suggestions = await api.suggestPurposes({
          crops: a.crops,
          markedText: a.markedText,
          labels: a.labels.map((l) => l.label),
          context: a.context,
          purposes: purposes.map((p) => p.text),
        });
        if (token === suggestToken.current) setAnalysis({ ...a, suggestions, suggestStatus: 'done' });
      } catch (e) {
        if (token === suggestToken.current) setAnalysis({ ...a, suggestStatus: 'error', suggestError: (e as Error).message });
      }
    },
    [purposes],
  );

  const selectGroup = (groupId: string) => {
    if (!doc) return;
    const g = groups.find((x) => x.id === groupId);
    if (!g) return;
    setSelectedAIId(undefined);
    const gs = g.strokeIds.map((id) => strokes.find((s) => s.id === id)!).filter(Boolean);
    // [tool assign] r8 -> r9*
    const labels = gs.map((s) => ({ strokeId: s.id, label: assignLabel(s, doc.words) }));
    // [tool extract] -> r10* + r11
    const { wordIdx, text } = extractMarkedText(gs, labels.map((l) => l.label), doc.words);
    const page = doc.pages[g.page - 1];
    const crops = [extractCrop(g, gs, page, doc.renderScale, lineRects(wordIdx, doc.words))];
    // [tool match] -> r12*
    const context = matchContext(wordIdx, doc.words);
    requestSuggestions({ groupId, labels, crops, markedText: text, markedWordIdx: wordIdx, context, suggestStatus: 'idle' });
  };

  // [human specify] r14, then [tool modify] r7_1 -> r7_2, which triggers process 3
  const confirmPurpose = (text: string) => {
    if (!analysis || !doc) return;
    const counts = new Map<MarkLabel, number>();
    analysis.labels.forEach((l) => counts.set(l.label, (counts.get(l.label) ?? 0) + 1));
    const markType = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'highlight';
    const existing = purposes.find((p) => p.text === text && p.sourceGroupId === analysis.groupId);
    const purpose: Purpose = existing ?? {
      id: uid('p'),
      text,
      sourceGroupId: analysis.groupId,
      sourceQuote: analysis.markedText,
      markType,
      findStatus: 'idle',
      unmatched: 0,
    };
    if (!existing) setPurposes((ps) => [...ps, purpose]);
    setGroupPurpose((gp) => ({ ...gp, [analysis.groupId]: purpose.id }));
    setGroups((gs) => gs.map((g) => (g.id === analysis.groupId ? { ...g, purposeId: purpose.id } : g)));
    runFind(purpose, analysis.markedWordIdx);
  };

  // ---------- process 3: [model_2 generate]~ -> r15*; [tool match] -> r16*; [tool translate] -> r17* (PageView) ----------
  const sourceIdx = useRef<Record<string, number[]>>({});
  const runFind = async (purpose: Purpose, excludeIdx?: number[]) => {
    if (!doc) return;
    if (excludeIdx) sourceIdx.current[purpose.id] = excludeIdx;
    const patch = (p: Partial<Purpose>) => setPurposes((ps) => ps.map((x) => (x.id === purpose.id ? { ...x, ...p } : x)));
    patch({ findStatus: 'loading', findError: undefined });
    try {
      const passages = await api.findPassages({ fullText: doc.fullText, purpose: purpose.text, sourceQuote: purpose.sourceQuote });
      setAI((cur) => {
        const { anns, unmatched } = anchorPassages(passages, doc.words, purpose, cur, sourceIdx.current[purpose.id] ?? []);
        patch({ findStatus: 'done', unmatched });
        return [...cur, ...anns];
      });
    } catch (e) {
      patch({ findStatus: 'error', findError: (e as Error).message });
    }
  };

  // ---------- process 4: [human evaluate] r20 -> [tool modify] r21*, r17_2 ----------
  const evaluate = (id: string, verdict: 'accepted' | 'rejected') =>
    setAI((cur) => cur.map((a) => (a.id === id ? { ...a, status: a.status === verdict ? 'pending' : verdict } : a)));

  // ---------- process 5: [human specify] r24 -> [tool compose] r25 ----------
  const addNote = (ann: AIAnnotation, note: string) =>
    setNotes((ns) => [
      ...ns,
      {
        id: uid('n'),
        annotationId: ann.id,
        quote: ann.quote,
        note,
        page: ann.page,
        purpose: purposes.find((p) => p.id === ann.purposeId)?.text ?? '',
        created: new Date().toISOString(),
      },
    ]);

  const exportNotes = () => {
    const blob = new Blob([JSON.stringify(notes, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'notes.json';
    a.click();
  };

  // ---------- process 6: r27 -> [tool translate] r28 (scroll + zoom-to + flash) ----------
  const jump = (t: { page: number; rect: Rect | null; frac?: number }) => {
    const sc = scroller.current;
    if (!sc) return;
    if (t.frac !== undefined) {
      sc.scrollTo({ top: t.frac * sc.scrollHeight - sc.clientHeight / 2, behavior: 'smooth' });
      return;
    }
    const el = sc.querySelector<HTMLElement>(`[data-page="${t.page}"]`);
    if (!el) return;
    const y = el.offsetTop + (t.rect?.y ?? 0) * zoom - sc.clientHeight / 3;
    sc.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
    if (t.rect) {
      setFlash({ page: t.page, rect: t.rect });
      setTimeout(() => setFlash(null), 1600);
    }
  };

  const onScroll = () => {
    const sc = scroller.current;
    if (!sc) return;
    setViewport({ top: sc.scrollTop / sc.scrollHeight, height: sc.clientHeight / sc.scrollHeight });
  };
  useEffect(onScroll, [doc, zoom]);

  // keyboard: P pen, H highlighter, V select, Esc closes, Cmd/Ctrl+Z undo stroke
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('textarea,input')) return;
      if ((e.metaKey || e.ctrlKey) && e.key === 'z') return undoStroke();
      if (e.key === 'p') setMode('pen');
      else if (e.key === 'h') setMode('highlighter');
      else if (e.key === 'v') setMode('select');
      else if (e.key === 'Escape') {
        setAnalysis(null);
        setSelectedAIId(undefined);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const selectedAI = ai.find((a) => a.id === selectedAIId);
  const aiByPurpose = useMemo(() => {
    const m: Record<string, AIAnnotation[]> = {};
    for (const a of ai) (m[a.purposeId] ??= []).push(a);
    return m;
  }, [ai]);

  const onFile = async (f: File) => {
    if (f.name.toLowerCase().endsWith('.pdf') || f.type === 'application/pdf') load({ kind: 'pdf', name: f.name, data: await f.arrayBuffer() });
    else load({ kind: 'text', name: f.name, text: await f.text() });
  };

  return (
    <div className="app">
      <header className="toolbar">
        <div className="brand">Ink Reader</div>
        <label className="btn">
          Open file…
          <input type="file" accept=".pdf,.txt,.md,application/pdf,text/plain" hidden onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
        </label>
        <button onClick={() => setPasteOpen(true)}>Paste text</button>
        <button onClick={() => load({ kind: 'text', name: SAMPLE_NAME, text: SAMPLE_TEXT })}>Sample</button>
        <span className="doc-name">{doc?.name}</span>
        <div className="spacer" />
        <div className="seg" role="radiogroup" aria-label="Tool">
          {(['pen', 'highlighter', 'select'] as Mode[]).map((m) => (
            <button key={m} className={mode === m ? 'on' : ''} onClick={() => setMode(m)} title={{ pen: 'Pen (P)', highlighter: 'Highlighter (H)', select: 'Select (V)' }[m]}>
              {{ pen: '✎ Pen', highlighter: '▮ Highlighter', select: '➤ Select' }[m]}
            </button>
          ))}
        </div>
        <button onClick={undoStroke} disabled={!strokes.length} title="Undo last stroke (Ctrl/Cmd+Z)">↶ Undo</button>
        <div className="seg">
          <button onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.1).toFixed(2)))}>−</button>
          <span className="zoom">{Math.round(zoom * 100)}%</span>
          <button onClick={() => setZoom((z) => Math.min(2, +(z + 0.1).toFixed(2)))}>+</button>
        </div>
        <label className="check">
          <input type="checkbox" checked={showRejected} onChange={(e) => setShowRejected(e.target.checked)} /> show rejected
        </label>
      </header>

      <main className="main">
        <div className="doc-scroll" ref={scroller} onScroll={onScroll}>
          {loading && <div className="loading center">Loading document…</div>}
          {loadError && <div className="error center">Could not load document: {loadError}</div>}
          {doc?.pages.map((pg) => (
            <PageView
              key={`${doc.name}-${pg.page}`}
              page={pg}
              zoom={zoom}
              mode={mode}
              strokes={strokes.filter((s) => s.page === pg.page)}
              groups={groups.filter((g) => g.page === pg.page)}
              ai={ai.filter((a) => a.page === pg.page)}
              showRejected={showRejected}
              selectedGroupId={analysis?.groupId}
              selectedAIId={selectedAIId}
              flash={flash?.page === pg.page ? flash.rect : null}
              onStroke={addStroke}
              onSelectGroup={selectGroup}
              onSelectAI={(id) => {
                setAnalysis(null);
                setSelectedAIId(id);
              }}
            />
          ))}
        </div>
        {doc && <Overview doc={doc} groups={groups} ai={ai} showRejected={showRejected} viewport={viewport} onJump={jump} />}

        <aside className="sidebar">
          {!analysis && !selectedAI && (
            <section className="panel hint">
              <h3>How it works</h3>
              <ol>
                <li>Mark the text with the <b>Pen</b> or <b>Highlighter</b> — underline, circle, strike, bracket in the margin.</li>
                <li>Switch to <b>Select</b> (V) and click your mark. The assistant guesses why you made it.</li>
                <li>Confirm a purpose. A second assistant marks similar passages (dashed purple).</li>
                <li>Click an AI mark to accept, reject, or add a note. Use the bar beside the pages to jump.</li>
              </ol>
            </section>
          )}
          {analysis && (
            <GroupInspector
              analysis={analysis}
              purposes={purposes}
              currentPurpose={purposes.find((p) => p.id === groupPurpose[analysis.groupId])}
              onRegenerate={() => requestSuggestions(analysis)}
              onConfirm={confirmPurpose}
              onClose={() => setAnalysis(null)}
            />
          )}
          {selectedAI && (
            <AIInspector
              ann={selectedAI}
              purpose={purposes.find((p) => p.id === selectedAI.purposeId)}
              onEvaluate={(v) => evaluate(selectedAI.id, v)}
              onNote={(n) => addNote(selectedAI, n)}
              onClose={() => setSelectedAIId(undefined)}
            />
          )}

          <section className="panel">
            <h3>Purposes <span className="count">{purposes.length}</span></h3>
            {!purposes.length && <p className="muted small">None yet. Purposes you confirm appear here.</p>}
            {purposes.map((p) => {
              const list = (aiByPurpose[p.id] ?? []).filter((a) => showRejected || a.status !== 'rejected');
              const acc = list.filter((a) => a.status === 'accepted').length;
              return (
                <div key={p.id} className="purpose">
                  <div className="row">
                    <strong className="grow">{p.text}</strong>
                    <button className="ghost small" disabled={p.findStatus === 'loading'} onClick={() => runFind(p)} title="Ask the assistant to search again">↻ Find more</button>
                  </div>
                  <div className="muted small">
                    {p.markType} · {list.length} found · {acc} accepted
                    {p.unmatched > 0 && ` · ${p.unmatched} quote(s) not located`}
                  </div>
                  {p.findStatus === 'loading' && <div className="loading">Searching the document…</div>}
                  {p.findStatus === 'error' && <div className="error">{p.findError}</div>}
                  {p.findStatus === 'done' && !list.length && <div className="muted small">No similar passages found.</div>}
                  <ul className="ai-list">
                    {list.map((a) => (
                      <li key={a.id} className={`ai-item ai-item-${a.status} ${a.id === selectedAIId ? 'sel' : ''}`}>
                        <button
                          className="linkish"
                          onClick={() => {
                            setAnalysis(null);
                            setSelectedAIId(a.id);
                            jump({ page: a.page, rect: a.rects[0] ?? null });
                          }}
                        >
                          <span className="pg">p{a.page}</span> {a.quote}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </section>

          <section className="panel">
            <div className="row">
              <h3 className="grow">Notes <span className="count">{notes.length}</span></h3>
              <button className="ghost small" disabled={!notes.length} onClick={exportNotes}>Export JSON</button>
            </div>
            {notes.map((n) => (
              <div key={n.id} className="note">
                <blockquote className="quote small">p{n.page} — {n.quote}</blockquote>
                <p>{n.note}</p>
              </div>
            ))}
          </section>
        </aside>
      </main>

      {pasteOpen && (
        <div className="modal-bg" onClick={() => setPasteOpen(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>Paste text</h3>
            <p className="muted small">Blank lines separate paragraphs; lines starting with # become headings.</p>
            <textarea rows={14} value={pasteText} onChange={(e) => setPasteText(e.target.value)} />
            <div className="row gap end">
              <button onClick={() => setPasteOpen(false)}>Cancel</button>
              <button
                className="primary"
                disabled={!pasteText.trim()}
                onClick={() => {
                  setPasteOpen(false);
                  load({ kind: 'text', name: 'Pasted text', text: pasteText });
                }}
              >
                Open
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
