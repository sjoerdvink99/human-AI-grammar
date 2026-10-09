import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  Cluster, ExtractedAnnotation, HistoryEntry, LocatedAnnotation, Point, Purpose, Rating, Stroke, TranslatedDocument,
} from './types';
import { translatePdf, translateText } from './doc/translate';
import { SAMPLE_TEXT, SAMPLE_TITLE } from './doc/sample';
import { addStrokeToClusters } from './ink/compose';
import { assignStrokeTypes } from './ink/assign';
import { extractAnnotation } from './ink/extract';
import { matchHistory } from './ink/matchHistory';
import { bboxOf, unionRect } from './ink/geometry';
import { locateSuggestions } from './doc/locate';
import * as api from './api';
import PageView, { type HighlightView } from './components/PageView';
import AnnotationPanel from './components/AnnotationPanel';
import AiAnnotationPanel from './components/AiAnnotationPanel';
import AnnotatedScrollbar from './components/AnnotatedScrollbar';

const PURPOSE_COLORS = ['#f6c945', '#5fb3f0', '#7bd389', '#f28dbb', '#b392f0', '#f59e5b'];
let counter = 0;
const uid = (prefix: string) => `${prefix}_${Date.now().toString(36)}_${(counter++).toString(36)}`;

type Status = 'idle' | 'loading' | 'error';
interface AnnotateRun { status: Status; error?: string; unmatched: number }

export default function App() {
  // ---- process 1 state
  const [doc, setDoc] = useState<TranslatedDocument | null>(null); // page_images, document_text, word_positions
  const [loadingDoc, setLoadingDoc] = useState<string | null>(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [strokes, setStrokes] = useState<Stroke[]>([]); // pen_strokes
  const [clusters, setClusters] = useState<Cluster[]>([]); // annotation_clusters
  const [mode, setMode] = useState<'pen' | 'select'>('pen');

  // ---- process 2 state
  const [history, setHistory] = useState<HistoryEntry[]>([]); // annotation_history
  const [selectedClusterId, setSelectedClusterId] = useState<string | null>(null); // selected_annotation
  const [extracted, setExtracted] = useState<ExtractedAnnotation | null>(null); // stroke_types, annotation_images, annotated_text
  const [historyMatches, setHistoryMatches] = useState<HistoryEntry[]>([]); // history_matches
  const [purposeOptions, setPurposeOptions] = useState<Record<string, string[]>>({}); // purpose_options per cluster
  const [purposeStatus, setPurposeStatus] = useState<Status>('idle');
  const [purposeError, setPurposeError] = useState<string | null>(null);
  const [purposes, setPurposes] = useState<Purpose[]>([]); // confirmed_purpose (one per round)
  const [clusterPurpose, setClusterPurpose] = useState<Record<string, string>>({});

  // ---- process 3-5 state
  const [located, setLocated] = useState<LocatedAnnotation[]>([]); // located_annotations / reviewed_annotations
  const [runs, setRuns] = useState<Record<string, AnnotateRun>>({});
  const [activeAnnotationId, setActiveAnnotationId] = useState<string | null>(null); // feedback_target / reply_target
  const [showDownRated, setShowDownRated] = useState(false);

  // ---- process 6 state
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  const [flashPage, setFlashPage] = useState<number | null>(null); // focused_page

  const purposeReq = useRef(0);

  useEffect(() => {
    api.getHistory().then(setHistory).catch(() => setHistory([]));
  }, []);
  useEffect(() => setScroller(scrollerRef.current), [doc]);

  // ===== Process 1: tool translate
  const openDocument = async (input: File | { text: string; title: string }) => {
    setLoadingDoc(input instanceof File ? input.name : input.title);
    try {
      const translated = input instanceof File
        ? input.type === 'application/pdf' || input.name.toLowerCase().endsWith('.pdf')
          ? await translatePdf(input)
          : translateText(await input.text(), input.name)
        : translateText(input.text, input.title);
      if (!translated.wordPositions.length) alert('No text could be read from this document; AI annotation will not work (scanned PDF?).');
      setDoc(translated);
      setStrokes([]); setClusters([]); setSelectedClusterId(null); setExtracted(null);
      setPurposes([]); setClusterPurpose({}); setLocated([]); setRuns({}); setActiveAnnotationId(null); setPurposeOptions({});
    } catch (e) {
      alert(`Could not open document: ${(e as Error).message}`);
    } finally {
      setLoadingDoc(null);
    }
  };

  // ===== Process 1: human generate + tool compose
  const onStroke = useCallback((page: number, points: Point[]) => {
    const stroke: Stroke = { id: uid('s'), page, points, t0: points[0].t, t1: points[points.length - 1].t };
    setStrokes((s) => [...s, stroke]);
    setClusters((cs) => addStrokeToClusters(cs, stroke, () => uid('c')));
  }, []);

  const removeStrokes = (ids: Set<string>) => {
    const remaining = strokes.filter((s) => !ids.has(s.id));
    setStrokes(remaining);
    setClusters((cs) =>
      cs
        .map((c) => ({ ...c, strokeIds: c.strokeIds.filter((id) => !ids.has(id)) }))
        .filter((c) => c.strokeIds.length)
        .map((c) => {
          const bb = c.strokeIds.map((id) => bboxOf(remaining.find((s) => s.id === id)!.points));
          return { ...c, bbox: bb.reduce(unionRect) };
        }),
    );
  };
  const undoStroke = () => {
    const last = strokes[strokes.length - 1];
    if (last) removeStrokes(new Set([last.id]));
  };

  // ===== Process 2: human select -> tool assign -> tool extract -> tool match -> model_1 generate~
  const requestPurposes = async (ex: ExtractedAnnotation, matches: HistoryEntry[]) => {
    const req = ++purposeReq.current;
    setPurposeStatus('loading');
    setPurposeError(null);
    try {
      const { purposes: options } = await api.generatePurposes({
        annotatedText: ex.annotatedText,
        strokeTypes: ex.strokeTypes,
        historyMatches: matches,
        imageDataUrl: ex.annotationImages[0],
      });
      if (req !== purposeReq.current) return;
      setPurposeOptions((o) => ({ ...o, [ex.clusterId]: options }));
      setPurposeStatus('idle');
    } catch (e) {
      if (req !== purposeReq.current) return;
      setPurposeStatus('error');
      setPurposeError((e as Error).message);
    }
  };

  const selectCluster = async (id: string) => {
    if (!doc) return;
    setSelectedClusterId(id);
    setActiveAnnotationId(null);
    setExtracted(null);
    const cluster = clusters.find((c) => c.id === id);
    if (!cluster) return;
    const cs = cluster.strokeIds.map((sid) => strokes.find((s) => s.id === sid)!).filter(Boolean);
    const types = assignStrokeTypes(cs, doc.wordPositions); // tool assign
    const ex = await extractAnnotation(cluster, cs, types, doc.wordPositions, doc.pageImages[cluster.page]); // tool extract
    const matches = matchHistory(ex.annotatedText, types, history); // tool match
    setExtracted(ex);
    setHistoryMatches(matches);
    if (purposeOptions[id]) {
      purposeReq.current++;
      setPurposeStatus('idle');
    } else {
      requestPurposes(ex, matches); // model_1 generate~
    }
  };

  // ===== Process 2: human specify -> tool modify ; then Process 3 is triggered
  const confirmPurpose = async (text: string) => {
    if (!extracted || !doc || !selectedClusterId) return;
    const existing = purposes.find((p) => p.text.toLowerCase() === text.toLowerCase());
    const purpose: Purpose = existing ?? {
      id: uid('p'),
      text,
      color: PURPOSE_COLORS[purposes.length % PURPOSE_COLORS.length],
      sourceClusterId: selectedClusterId,
    };
    if (!existing) setPurposes((ps) => [...ps, purpose]);
    setClusterPurpose((m) => ({ ...m, [selectedClusterId]: purpose.id }));
    // tool modify: annotation_history_1 -> annotation_history_2
    api
      .appendHistory({ id: uid('h'), text: extracted.annotatedText, strokeTypes: extracted.strokeTypes, purpose: text, createdAt: new Date().toISOString() })
      .then(setHistory)
      .catch((e) => console.error('history', e));
    setSelectedClusterId(null);
    runAnnotate(purpose);
  };

  // ===== Process 3: model_2 generate~ -> tool match -> tool translate (highlights rendered in PageView)
  const runAnnotate = async (purpose: Purpose) => {
    if (!doc) return;
    setRuns((r) => ({ ...r, [purpose.id]: { status: 'loading', unmatched: 0 } }));
    try {
      const { annotations } = await api.generateAnnotations({ documentText: doc.documentText, purpose: purpose.text });
      const { located: found, unmatched } = locateSuggestions(annotations, doc.wordPositions, purpose.id, () => uid('a'));
      setLocated((ls) => [...ls.filter((l) => l.purposeId !== purpose.id), ...found]);
      setRuns((r) => ({ ...r, [purpose.id]: { status: 'idle', unmatched: unmatched.length } }));
    } catch (e) {
      setRuns((r) => ({ ...r, [purpose.id]: { status: 'error', error: (e as Error).message, unmatched: 0 } }));
    }
  };

  // ===== Process 4: human evaluate -> tool modify (reviewed_annotations, highlights_2)
  const rateAnnotation = (id: string, rating: Rating | undefined) =>
    setLocated((ls) => ls.map((l) => (l.id === id ? { ...l, rating } : l)));

  // ===== Process 5: human specify -> tool compose (feedback_thread)
  const addReply = (id: string, text: string) =>
    setLocated((ls) => ls.map((l) => (l.id === id ? { ...l, thread: [...l.thread, { author: 'reader', text, at: new Date().toISOString() }] } : l)));

  const selectAnnotation = (id: string) => {
    setActiveAnnotationId(id);
    setSelectedClusterId(null);
  };

  // ===== Process 6: human select on scrollbar -> tool translate (focused_page)
  const navigate = (t: { page: number; y: number; annotationId?: string }) => {
    const el = scrollerRef.current?.querySelector<HTMLElement>(`.page[data-page="${t.page}"]`);
    if (!el || !doc) return;
    const offset = (t.y / doc.pageImages[t.page].height) * el.offsetHeight;
    scrollerRef.current!.scrollTo({ top: el.offsetTop + offset - 140, behavior: 'smooth' });
    setFlashPage(t.page);
    window.setTimeout(() => setFlashPage((p) => (p === t.page ? null : p)), 1200);
  };

  const purposeById = useMemo(() => Object.fromEntries(purposes.map((p) => [p.id, p])), [purposes]);
  const highlights: HighlightView[] = useMemo(
    () => located.map((a) => ({ annotation: a, color: purposeById[a.purposeId]?.color ?? '#ccc' })),
    [located, purposeById],
  );
  const clusterColors = useMemo(
    () => Object.fromEntries(Object.entries(clusterPurpose).map(([c, p]) => [c, purposeById[p]?.color])),
    [clusterPurpose, purposeById],
  );
  const activeAnnotation = located.find((l) => l.id === activeAnnotationId);

  // ===== Start screen
  if (!doc) {
    return (
      <div className="start">
        <h1>Ink Purpose Reader</h1>
        <p>Annotate a document with a pen. Ask the AI what an annotation was for, confirm the purpose, and let it annotate the rest of the document the same way.</p>
        {loadingDoc ? (
          <p className="loading"><span className="spinner" /> Opening {loadingDoc}…</p>
        ) : (
          <div className="start-actions">
            <label className="primary filebtn">
              Open PDF or text file
              <input type="file" accept=".pdf,.txt,.md,application/pdf,text/plain" onChange={(e) => e.target.files?.[0] && openDocument(e.target.files[0])} />
            </label>
            <button className="secondary" onClick={() => setPasteOpen((v) => !v)}>Paste text</button>
            <button className="secondary" onClick={() => openDocument({ text: SAMPLE_TEXT, title: SAMPLE_TITLE })}>Use sample essay</button>
          </div>
        )}
        {pasteOpen && (
          <div className="paste">
            <textarea rows={12} value={pasteText} onChange={(e) => setPasteText(e.target.value)} placeholder="Paste a document. First line is the title; blank lines separate paragraphs." />
            <button className="primary" disabled={!pasteText.trim()} onClick={() => openDocument({ text: pasteText, title: pasteText.trim().split('\n')[0].slice(0, 80) })}>
              Open
            </button>
          </div>
        )}
        {history.length > 0 && <p className="muted small">Annotation history: {history.length} confirmed purpose{history.length > 1 ? 's' : ''}.</p>}
      </div>
    );
  }

  return (
    <div className="app">
      <header className="toolbar">
        <strong className="title" title={doc.title}>{doc.title}</strong>
        <div className="seg">
          <button className={mode === 'pen' ? 'on' : ''} onClick={() => setMode('pen')} title="Draw with the pen (tap to select)">✎ Pen</button>
          <button className={mode === 'select' ? 'on' : ''} onClick={() => setMode('select')} title="Select annotations">➚ Select</button>
        </div>
        <button onClick={undoStroke} disabled={!strokes.length}>↶ Undo stroke</button>
        <label className="check">
          <input type="checkbox" checked={showDownRated} onChange={(e) => setShowDownRated(e.target.checked)} /> Show 👎 annotations
        </label>
        <span className="spacer" />
        <button onClick={() => { if (confirm('Close this document? Ink and AI annotations will be discarded.')) setDoc(null); }}>Close document</button>
      </header>

      <div className="workspace">
        <div className="scroller" ref={scrollerRef}>
          {doc.pageImages.map((p) => (
            <PageView
              key={p.page}
              page={p}
              strokes={strokes.filter((s) => s.page === p.page)}
              clusters={clusters.filter((c) => c.page === p.page)}
              clusterColors={clusterColors}
              highlights={highlights.filter((h) => h.annotation.rects.some((r) => r.page === p.page))}
              mode={mode}
              selectedClusterId={selectedClusterId}
              activeAnnotationId={activeAnnotationId}
              showDownRated={showDownRated}
              flash={flashPage === p.page}
              onStroke={(pts) => onStroke(p.page, pts)}
              onSelectCluster={selectCluster}
              onSelectHighlight={selectAnnotation}
            />
          ))}
        </div>
        <AnnotatedScrollbar
          scroller={scroller}
          pages={doc.pageImages}
          clusters={clusters}
          highlights={highlights}
          showDownRated={showDownRated}
          onNavigate={navigate}
        />
        <aside className="panel">
          {selectedClusterId ? (
            <AnnotationPanel
              extracted={extracted}
              historyMatches={historyMatches}
              options={purposeOptions[selectedClusterId] ?? null}
              status={purposeStatus}
              error={purposeError}
              confirmed={purposeById[clusterPurpose[selectedClusterId]]}
              onRegenerate={() => extracted && requestPurposes(extracted, historyMatches)}
              onConfirm={confirmPurpose}
              onDelete={() => {
                const c = clusters.find((x) => x.id === selectedClusterId);
                if (c) removeStrokes(new Set(c.strokeIds));
                setSelectedClusterId(null);
              }}
              onClose={() => setSelectedClusterId(null)}
            />
          ) : activeAnnotation ? (
            <AiAnnotationPanel
              annotation={activeAnnotation}
              purpose={purposeById[activeAnnotation.purposeId]}
              onRate={(r) => rateAnnotation(activeAnnotation.id, r)}
              onReply={(t) => addReply(activeAnnotation.id, t)}
              onClose={() => setActiveAnnotationId(null)}
            />
          ) : (
            <Overview
              purposes={purposes}
              runs={runs}
              located={located}
              clusterCount={clusters.length}
              onSelect={(a) => { selectAnnotation(a.id); navigate({ page: a.rects[0].page, y: a.rects[0].y }); }}
              onRetry={runAnnotate}
            />
          )}
        </aside>
      </div>
    </div>
  );
}

function Overview(p: {
  purposes: Purpose[];
  runs: Record<string, AnnotateRun>;
  located: LocatedAnnotation[];
  clusterCount: number;
  onSelect: (a: LocatedAnnotation) => void;
  onRetry: (p: Purpose) => void;
}) {
  return (
    <section className="panel-section">
      <h2>Annotations</h2>
      {!p.purposes.length && (
        <ol className="howto">
          <li>Mark the document with the pen: underline, circle, bracket a passage, or scribble in the margin.</li>
          <li>Click the <b>?</b> badge next to your ink (or tap the ink) to ask what it was for.</li>
          <li>Confirm a purpose; the AI annotates the rest of the document for it.</li>
          <li>Rate or reply to AI annotations; use the scrollbar marks to jump around.</li>
        </ol>
      )}
      {p.clusterCount > 0 && !p.purposes.length && <p className="muted small">{p.clusterCount} ink annotation{p.clusterCount > 1 ? 's' : ''} on the page.</p>}
      {p.purposes.map((purpose) => {
        const run = p.runs[purpose.id];
        const items = p.located.filter((l) => l.purposeId === purpose.id);
        return (
          <div key={purpose.id} className="purpose-group">
            <h3><span className="swatch" style={{ background: purpose.color }} />{purpose.text}</h3>
            {run?.status === 'loading' && <p className="loading"><span className="spinner" /> Annotating the document…</p>}
            {run?.status === 'error' && (
              <p className="error">{run.error} <button onClick={() => p.onRetry(purpose)}>Retry</button></p>
            )}
            {run?.status === 'idle' && (
              <p className="muted small">
                {items.length} found{run.unmatched ? `, ${run.unmatched} suggestion(s) could not be located in the text` : ''}.{' '}
                <button className="link" onClick={() => p.onRetry(purpose)}>Regenerate</button>
              </p>
            )}
            <ul className="ai-list">
              {items.map((a) => (
                <li key={a.id} className={a.rating ? `rated-${a.rating}` : ''} onClick={() => p.onSelect(a)}>
                  <span className="quote">“{a.quote.length > 90 ? a.quote.slice(0, 90) + '…' : a.quote}”</span>
                  <span className="meta">p. {a.page + 1}{a.rating === 'up' ? ' · 👍' : a.rating === 'down' ? ' · 👎' : ''}{a.thread.length > 1 ? ` · ${a.thread.length - 1} repl${a.thread.length > 2 ? 'ies' : 'y'}` : ''}</span>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </section>
  );
}
