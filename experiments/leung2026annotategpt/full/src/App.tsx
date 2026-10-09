import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AnnotationCluster, LocatedAnnotation, PenStroke, PreparedDocument, Rating, ScrollMarker } from './types';
import { preparePdf } from './tools/preparePdf';
import { addStrokeToClusters } from './tools/clusterStrokes';
import { classifyStrokes } from './tools/classifyStrokes';
import { extractAnnotatedText, extractAnnotationImages } from './tools/extractAnnotation';
import { locateAnnotations } from './tools/locateAnnotations';
import { addReply, applyRating, toHighlights } from './tools/highlights';
import { buildScrollMarkers } from './tools/scrollbar';
import * as api from './api';
import { PageView, type Mode } from './components/PageView';
import { PurposePanel, type PurposeSession } from './components/PurposePanel';
import { FeedbackPopover } from './components/FeedbackPopover';
import { AnnotationScrollbar } from './components/AnnotationScrollbar';

/** One run of process 3 (one per confirmed purpose). */
interface FeedbackJob {
  id: string;
  clusterId: string;
  purpose: string;
  stage: 'generating' | 'done' | 'error';
  placed?: number;
  notFound?: string[];
  error?: string;
}

export default function App() {
  // ---- process 1 state
  const [doc, setDoc] = useState<PreparedDocument | null>(null); // page_images, document_text, word_positions
  const [loading, setLoading] = useState<string | null>(null);
  const [strokes, setStrokes] = useState<PenStroke[]>([]); // pen_strokes
  const [clusters, setClusters] = useState<AnnotationCluster[]>([]); // annotation_clusters
  const [mode, setMode] = useState<Mode>('pen');

  // ---- process 2 state
  const [selectedClusterId, setSelectedClusterId] = useState<string | null>(null); // selected_annotation
  const [session, setSession] = useState<PurposeSession | null>(null);

  // ---- process 3–5 state
  const [annotations, setAnnotations] = useState<LocatedAnnotation[]>([]); // located_annotations / reviewed_annotations
  const [jobs, setJobs] = useState<FeedbackJob[]>([]);
  const [activeAnnotationId, setActiveAnnotationId] = useState<string | null>(null); // feedback_target / reply_target

  // ---- process 6 state
  const [flashId, setFlashId] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const strokesRef = useRef(strokes);
  strokesRef.current = strokes;
  const docRef = useRef(doc);
  docRef.current = doc;

  // ======== Process 1: [tool translate] document -> page_images + document_text + word_positions
  const openDocument = async (data: ArrayBuffer, name: string) => {
    setLoading(`Preparing ${name}…`);
    try {
      const prepared = await preparePdf(data, name);
      setDoc(prepared);
      (window as unknown as { __systemx?: PreparedDocument }).__systemx = prepared; // used by scripts/e2e.mjs
      setStrokes([]); setClusters([]); setAnnotations([]); setJobs([]);
      setSession(null); setSelectedClusterId(null); setActiveAnnotationId(null);
    } catch (e) {
      alert(`Could not open PDF: ${(e as Error).message}`);
    } finally {
      setLoading(null);
    }
  };

  const loadSample = async () => {
    const res = await fetch('/sample-essay.pdf');
    await openDocument(await res.arrayBuffer(), 'sample-essay.pdf');
  };

  // ======== Process 1: [human generate] pen_strokes, then [tool compose] annotation_clusters
  const onStroke = (stroke: PenStroke) => {
    const all = [...strokesRef.current, stroke];
    setStrokes(all);
    setClusters((cs) => addStrokeToClusters(cs, stroke, new Map(all.map((s) => [s.id, s]))));
  };

  // ======== Process 2: [human select] -> [tool assign] -> [tool extract] -> [tool match] -> [model_1 generate]~
  const runInference = useCallback(async (clusterId: string, cluster: AnnotationCluster, previous?: PurposeSession) => {
    const d = docRef.current;
    if (!d) return;
    const clusterStrokes = strokesRef.current.filter((s) => cluster.strokeIds.includes(s.id));
    const page = d.pageImages[cluster.page];
    const base: PurposeSession = previous ?? { clusterId, stage: 'extracting', rounds: [], confirmedPurpose: cluster.purpose };
    const update = (patch: Partial<PurposeSession>) =>
      setSession((s) => (s && s.clusterId === clusterId ? { ...s, ...patch } : s));
    setSession({ ...base, stage: previous ? 'inferring' : 'extracting', error: undefined });

    try {
      let { strokeTypes, annotatedText, annotationImages, historyMatches } = base;
      if (!strokeTypes || !annotatedText || !annotationImages || !historyMatches) {
        strokeTypes = classifyStrokes(clusterStrokes, d.wordPositions, page.height / page.width); // [tool assign]
        annotatedText = extractAnnotatedText(cluster, d.wordPositions, d.documentText); // [tool extract]
        annotationImages = await extractAnnotationImages(cluster, clusterStrokes, page); // [tool extract]
        update({ strokeTypes, annotatedText, annotationImages });
        historyMatches = await api.matchHistory(strokeTypes, `${annotatedText.marked} — ${annotatedText.context}`); // [tool match]
        update({ historyMatches, stage: 'inferring' });
      }
      const options = await api.inferPurpose({ // [model_1 generate]~
        annotationImages, annotatedText, strokeTypes, historyMatches,
        avoid: base.rounds.flat(),
      });
      setSession((s) => (s && s.clusterId === clusterId ? { ...s, stage: 'options', rounds: [...s.rounds, options] } : s));
    } catch (e) {
      update({ stage: 'error', error: (e as Error).message });
    }
  }, []);

  const selectCluster = (id: string) => {
    setActiveAnnotationId(null);
    setSelectedClusterId(id);
    const c = clusters.find((x) => x.id === id);
    if (!c) return;
    if (session?.clusterId === id && session.stage !== 'error') return; // already open
    // Confirmed clusters are re-inferred too; the panel shows the confirmed purpose alongside.
    void runInference(id, c);
  };

  // ======== Process 2: [human specify] confirmed_purpose -> [tool modify] annotation_history
  const confirmPurpose = async (purpose: string) => {
    if (!session) return;
    const cluster = clusters.find((c) => c.id === session.clusterId);
    if (!cluster) return;
    setSession({ ...session, stage: 'saving' });
    try {
      await api.saveToHistory({
        purpose,
        strokeTypes: session.strokeTypes ?? [],
        annotatedText: session.annotatedText ? `${session.annotatedText.marked} — ${session.annotatedText.context}` : '',
      });
      setClusters((cs) => cs.map((c) => (c.id === cluster.id ? { ...c, purpose } : c)));
      setSession({ ...session, stage: 'options', confirmedPurpose: purpose });
      // A changed purpose replaces the earlier unrated suggestions from this annotation.
      setAnnotations((as) => as.filter((a) => a.sourceClusterId !== cluster.id || a.rating));
      void runFeedback(cluster, purpose, session.annotatedText?.wordIndices ?? [], session.annotatedText?.marked);
    } catch (e) {
      setSession({ ...session, stage: 'error', error: (e as Error).message });
    }
  };

  // ======== Process 3: [model_2 generate]~ -> [tool match] -> [tool translate]
  const runFeedback = async (cluster: AnnotationCluster, purpose: string, excludeWordIndices: number[], sourceText?: string) => {
    const d = docRef.current;
    if (!d) return;
    const jobId = crypto.randomUUID().slice(0, 8);
    setJobs((js) => [{ id: jobId, clusterId: cluster.id, purpose, stage: 'generating' }, ...js]);
    try {
      const suggestions = await api.generateFeedback({ documentText: d.documentText, confirmedPurpose: purpose, sourceText });
      const { located, notFound } = locateAnnotations(suggestions, d.wordPositions, {
        purpose, sourceClusterId: cluster.id, excludeWordIndices, idPrefix: jobId,
      });
      setAnnotations((as) => [...as, ...located]);
      setJobs((js) => js.map((j) => (j.id === jobId ? { ...j, stage: 'done', placed: located.length, notFound: notFound.map((n) => n.sentence) } : j)));
    } catch (e) {
      setJobs((js) => js.map((j) => (j.id === jobId ? { ...j, stage: 'error', error: (e as Error).message } : j)));
    }
  };

  const highlights = useMemo(() => (doc ? toHighlights(annotations, doc.wordPositions) : []), [annotations, doc]);

  // ======== Process 4 / 5: select highlight, rate, reply
  const selectHighlight = (id: string) => {
    setActiveAnnotationId(id);
    setSelectedClusterId(null);
  };
  const rate = (id: string, r: Rating) => {
    setAnnotations((as) => applyRating(as, id, r));
    if (r === 'reject') setActiveAnnotationId(null);
  };
  const reply = (id: string, text: string) => setAnnotations((as) => addReply(as, id, text));

  // ======== Process 6: scrollbar markers and navigation
  const markers = useMemo(
    () => (doc ? buildScrollMarkers(clusters, annotations, highlights, doc.pageImages.length) : []),
    [clusters, annotations, highlights, doc],
  );
  const scrollToPageY = (page: number, y: number) => {
    const el = scrollRef.current;
    const pageEl = el?.querySelector<HTMLElement>(`.page[data-page="${page}"]`);
    if (!el || !pageEl) return;
    const target = pageEl.offsetTop + y * pageEl.offsetHeight - el.clientHeight / 2;
    el.scrollTo({ top: Math.max(0, target), behavior: 'smooth' });
  };
  const navigate = (m: ScrollMarker) => {
    scrollToPageY(m.page, m.y);
    setFlashId(m.id);
  };
  useEffect(() => {
    if (!flashId) return;
    const t = setTimeout(() => setFlashId(null), 1600);
    return () => clearTimeout(t);
  }, [flashId]);
  const track = (f: number) => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: f * el.scrollHeight - el.clientHeight / 2, behavior: 'smooth' });
  };

  // Escape closes popovers / panels.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setActiveAnnotationId(null); setSelectedClusterId(null); }
      if (e.key === 'p' && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) setMode('pen');
      if (e.key === 's' && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) setMode('select');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const active = annotations.find((a) => a.id === activeAnnotationId) ?? null;
  const activeHighlight = highlights.find((h) => h.annotationId === activeAnnotationId);
  const pending = annotations.filter((a) => !a.rating).length;

  return (
    <div className="app">
      <header className="toolbar">
        <h1>Essay Review</h1>
        <label className="button">
          Open PDF
          <input type="file" accept="application/pdf" hidden onChange={async (e) => {
            const f = e.target.files?.[0];
            if (f) await openDocument(await f.arrayBuffer(), f.name);
            e.target.value = '';
          }} />
        </label>
        <button onClick={loadSample}>Load sample essay</button>
        <div className="mode-toggle" role="group" aria-label="Input mode">
          <button className={mode === 'pen' ? 'on' : ''} onClick={() => setMode('pen')} title="Pen (P)">✎ Pen</button>
          <button className={mode === 'select' ? 'on' : ''} onClick={() => setMode('select')} title="Select (S)">☝ Select</button>
        </div>
        <span className="doc-name">{doc?.name}</span>
        {doc && (
          <span className="counts">
            {clusters.length} annotation{clusters.length === 1 ? '' : 's'} · {annotations.length} AI comment{annotations.length === 1 ? '' : 's'}{pending ? ` (${pending} to review)` : ''}
          </span>
        )}
      </header>

      <main className="workspace">
        <div className="doc-area">
          <div className="doc-scroll" ref={scrollRef}>
            {!doc && (
              <div className="empty">
                {loading ?? (
                  <>
                    <p>Open an essay PDF to start reviewing.</p>
                    <button onClick={loadSample}>Load sample essay</button>
                  </>
                )}
              </div>
            )}
            {doc && (
              <div className="pages">
                {doc.pageImages.map((img) => (
                  <PageView
                    key={img.page}
                    image={img}
                    strokes={strokes.filter((s) => s.page === img.page)}
                    clusters={clusters.filter((c) => c.page === img.page)}
                    highlights={highlights}
                    mode={mode}
                    selectedClusterId={selectedClusterId}
                    activeAnnotationId={activeAnnotationId}
                    flashId={flashId}
                    onStroke={onStroke}
                    onSelectCluster={selectCluster}
                    onSelectHighlight={selectHighlight}
                    onBackground={() => { setActiveAnnotationId(null); }}
                  >
                    {active && activeHighlight && activeHighlight.rects[0]?.page === img.page && (
                      <FeedbackPopover
                        annotation={active}
                        anchor={activeHighlight.rects.filter((r) => r.page === img.page).at(-1)!}
                        onRate={(r) => rate(active.id, r)}
                        onReply={(t) => reply(active.id, t)}
                        onClose={() => setActiveAnnotationId(null)}
                      />
                    )}
                  </PageView>
                ))}
              </div>
            )}
          </div>
          {doc && (
            <AnnotationScrollbar markers={markers} scrollRef={scrollRef} onNavigate={navigate} onTrack={track} contentKey={doc.name + doc.pageImages.length} />
          )}
        </div>

        <aside className="sidebar">
          {session && selectedClusterId === session.clusterId ? (
            <PurposePanel
              key={session.clusterId}
              session={session}
              onConfirm={confirmPurpose}
              onRegenerate={() => {
                const c = clusters.find((x) => x.id === session.clusterId);
                if (c) void runInference(c.id, c, session);
              }}
              onRetry={() => {
                const c = clusters.find((x) => x.id === session.clusterId);
                if (c) void runInference(c.id, c, session.annotationImages && session.historyMatches ? session : undefined);
              }}
              onClose={() => setSelectedClusterId(null)}
            />
          ) : (
            <section className="panel help">
              <h2>How it works</h2>
              <ol>
                <li><b>Mark up</b> the essay with the pen: underline, circle, strike out, or write in the margin.</li>
                <li><b>Tap</b> one of your marks (Select mode, or a quick pen tap). The assistant proposes what it is for; pick one or write your own.</li>
                <li>The assistant then <b>finds similar passages</b> elsewhere and highlights them in yellow.</li>
                <li><b>Tap a highlight</b> to read the comment, rate it, or reply.</li>
                <li>Use the <b>marker bar</b> at the right edge of the document to jump between annotations.</li>
              </ol>
              <div className="legend">
                <span><i className="sw manual" /> your annotation</span>
                <span><i className="sw assistant" /> AI suggestion</span>
                <span><i className="sw accept" /> accepted</span>
                <span><i className="sw helpful" /> helpful</span>
              </div>
            </section>
          )}

          {jobs.length > 0 && (
            <section className="panel jobs">
              <h2>Assistant activity</h2>
              <ul>
                {jobs.map((j) => (
                  <li key={j.id} className={`job job-${j.stage}`}>
                    <p className="small"><b>{j.purpose}</b></p>
                    {j.stage === 'generating' && <p className="loading small">Looking for related passages…</p>}
                    {j.stage === 'done' && (
                      <p className="small muted">
                        {j.placed ? `${j.placed} suggestion${j.placed > 1 ? 's' : ''} highlighted` : 'No similar passages found'}
                        {j.notFound?.length ? ` · ${j.notFound.length} could not be located` : ''}
                      </p>
                    )}
                    {j.stage === 'error' && (
                      <p className="small error-text">
                        {j.error}{' '}
                        <button className="link" onClick={() => {
                          const c = clusters.find((x) => x.id === j.clusterId);
                          setJobs((js) => js.filter((x) => x.id !== j.id));
                          if (c) void runFeedback(c, j.purpose, [], undefined);
                        }}>Retry</button>
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </main>
    </div>
  );
}
