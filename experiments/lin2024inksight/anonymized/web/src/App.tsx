import { useEffect, useState } from 'react';
import type {
  Anchor, Annotation, Brush, ChartSpec, FactType, Insight, Row, SelectionKind, StoryGraph as Graph, Suggestion,
} from '../../shared/types';
import {
  assignSelectionKind, composeAnnotations, composeSuggestions, expandSegments, extractFacts,
  extractSegmentFacts, formatNum, formatX, selectFactTypes, selectRows, stripTags, translateFacts,
} from '../../shared/tools';
import { DATASETS } from './datasets';
import { requestCaption, requestSuggestions } from './api';
import ChartView from './components/ChartView';
import StoryGraph from './components/StoryGraph';
import { AnnotationEditor, AnnotationList, CaptionPanel, DataPicker, PipelineTrace, SuggestionsPanel } from './components/Panels';

interface Saved {
  datasetKey: string;
  spec: ChartSpec;
  insights: Insight[];
  anchors: Anchor[];
  annotations: Annotation[];
  storyVersions: Graph[];
}
const STORE = 'system-x-v1';
const EMPTY_GRAPH: Graph = { nodes: [], edges: [] };

function load(): Saved {
  try {
    const s = JSON.parse(localStorage.getItem(STORE) || 'null');
    if (s?.spec) return s;
  } catch { /* ignore */ }
  return { datasetKey: DATASETS[0].key, spec: DATASETS[0].make(), insights: [], anchors: [], annotations: [], storyVersions: [EMPTY_GRAPH] };
}

export default function App() {
  const initial = load();
  const [datasetKey, setDatasetKey] = useState(initial.datasetKey);
  // r2 (rendered as r1 by ChartView)
  const [spec, setSpec] = useState<ChartSpec>(initial.spec);
  // process 1 working state for the current selection
  const [brush, setBrush] = useState<Brush | null>(null); // r3
  const [kind, setKind] = useState<SelectionKind | null>(null); // r4
  const [rows, setRows] = useState<Row[]>([]); // r5
  const [factTypes, setFactTypes] = useState<FactType[]>([]); // r6*
  const [sentences, setSentences] = useState<string[]>([]); // r8*
  // process 1 outputs, accumulated across selections
  const [insights, setInsights] = useState<Insight[]>(initial.insights); // r9 (one per selection)
  const [anchors, setAnchors] = useState<Anchor[]>(initial.anchors); // r10*
  const [annotations, setAnnotations] = useState<Annotation[]>(initial.annotations); // r11*
  // process 2
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]); // r16*
  const [suggestionIds, setSuggestionIds] = useState<string[]>([]); // r17*
  // process 4/5
  const [storyIds, setStoryIds] = useState<string[]>([]); // r18*
  const [storyVersions, setStoryVersions] = useState<Graph[]>(initial.storyVersions); // r19 versions
  const [story, setStory] = useState<Graph>(initial.storyVersions[initial.storyVersions.length - 1]); // r19 current
  // process 6
  const [selectedAnnotationId, setSelectedAnnotationId] = useState<string | null>(null); // r20

  const [busy, setBusy] = useState<null | 'caption' | 'suggestions'>(null);
  const [error, setError] = useState<string | null>(null);
  const [activeInsightId, setActiveInsightId] = useState<string | null>(null);

  useEffect(() => {
    const s: Saved = { datasetKey, spec, insights, anchors, annotations, storyVersions };
    try { localStorage.setItem(STORE, JSON.stringify(s)); } catch { /* quota */ }
  }, [datasetKey, spec, insights, anchors, annotations, storyVersions]);

  const brushText = (b: Brush, k: SelectionKind) =>
    k === 'point'
      ? `the single position ${formatX((b.x0 + b.x1) / 2, spec)}`
      : `${spec.xField} from ${formatX(b.x0, spec)} to ${formatX(b.x1, spec)}` +
        (k === 'box' ? ` and ${spec.yField} between ${formatNum(b.y0)} and ${formatNum(b.y1)}` : '') +
        ` in the chart "${spec.title}"`;

  // ---------- process 1 ----------
  async function runProcess1(b: Brush, replaceInsightId?: string) {
    setError(null);
    setSuggestions([]);
    setSuggestionIds([]);
    setBrush(b);
    const k = assignSelectionKind(spec, b); // tool_1 assign
    const r = selectRows(spec, b, k); // tool_1 select
    const types = selectFactTypes(spec, r); // tool_2 select
    const facts = extractFacts(spec, r, types); // tool_2 extract
    const sents = translateFacts(facts, spec); // tool_3 translate
    setKind(k);
    setRows(r);
    setFactTypes(types);
    setSentences(sents);
    if (!sents.length) { setError('The selection contains no data points.'); return; }

    setBusy('caption');
    try {
      const raw = await requestCaption(b, brushText(b, k), sents); // [model modify]~
      const insightId = replaceInsightId ?? `i${Date.now().toString(36)}`;
      const composed = composeAnnotations(raw, b, insightId); // tool_4 compose
      const insight: Insight = { id: insightId, brush: b, rawCaption: raw, captionVersions: [stripTags(raw)] };
      const dropped = new Set(annotations.filter((a) => a.insightId === insightId).map((a) => a.anchorId));
      setInsights((xs) => (replaceInsightId
        ? xs.map((x) => (x.id === insightId ? { ...insight, captionVersions: [...x.captionVersions, insight.captionVersions[0]] } : x))
        : [...xs, insight]));
      setAnchors((xs) => [...xs.filter((a) => !dropped.has(a.id)), ...composed.anchors]);
      setAnnotations((xs) => [...xs.filter((a) => a.insightId !== insightId), ...composed.annotations]);
      setActiveInsightId(insightId);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  // ---------- process 2 ----------
  async function runProcess2() {
    if (!brush || !rows.length) return;
    setError(null);
    const segments = expandSegments(spec, brush, rows); // tool_2 expand -> r12*
    if (!segments.length) { setError('No related parts of the chart were found.'); return; }
    const facts = extractSegmentFacts(spec, segments); // tool_2 extract -> r13*
    const sents = translateFacts(facts, spec); // tool_3 translate -> r14*
    setBusy('suggestions');
    try {
      const texts = await requestSuggestions(sents); // [model modify]~ -> r15*
      setSuggestions(composeSuggestions(texts)); // tool_4 compose -> r16*
      setSuggestionIds([]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  // ---------- dataset switch ----------
  function changeSpec(key: string, s: ChartSpec) {
    setDatasetKey(key);
    setSpec(s);
    setBrush(null); setKind(null); setRows([]); setFactTypes([]); setSentences([]);
    setInsights([]); setAnchors([]); setAnnotations([]); setSuggestions([]); setSuggestionIds([]);
    setStoryIds([]); setStoryVersions([EMPTY_GRAPH]); setStory(EMPTY_GRAPH); setSelectedAnnotationId(null);
  }

  // ---------- process 4: compose story from selected annotations ----------
  function addToStory() {
    const existing = new Set(story.nodes.map((n) => n.annotationId));
    const picked = storyIds.map((id) => annotations.find((a) => a.id === id)).filter((a): a is Annotation => !!a && !existing.has(a.id));
    const startX = story.nodes.length ? Math.max(...story.nodes.map((n) => n.x)) + 260 : 0;
    const newNodes = picked.map((a, i) => ({ id: `n_${a.id}`, annotationId: a.id, label: a.text, x: startX + i * 260, y: (i % 2) * 90 }));
    const newEdges = newNodes.slice(1).map((n, i) => ({ id: `e_${newNodes[i].id}_${n.id}`, source: newNodes[i].id, target: n.id, label: '' }));
    commitStory({ nodes: [...story.nodes, ...newNodes], edges: [...story.edges, ...newEdges] });
    setStoryIds([]);
  }
  function commitStory(g: Graph) {
    setStory(g);
    setStoryVersions((v) => [...v, g]);
  }

  const activeInsight = insights.find((i) => i.id === activeInsightId) ?? insights[insights.length - 1];
  const selectedAnnotation = annotations.find((a) => a.id === selectedAnnotationId);
  const checkedSuggestions = suggestions.filter((s) => suggestionIds.includes(s.id));

  return (
    <div className="app">
      <header>
        <h1>System X <span className="muted">— chart annotation & story builder</span></h1>
        <DataPicker current={datasetKey} onSpec={changeSpec} />
      </header>

      <main>
        <section className="chart-col">
          <div className="card">
            <h2>{spec.title}</h2>
            <ChartView
              spec={spec} brush={brush} annotations={annotations} anchors={anchors}
              suggestions={checkedSuggestions} selectedAnnotationId={selectedAnnotationId} busy={!!busy}
              onBrush={(b) => runProcess1(b)}
              onSelectAnnotation={setSelectedAnnotationId}
              onMoveAnchor={(id, x, y) => setAnchors((xs) => xs.map((a) => (a.id === id ? { ...a, x, y } : a)))}
              onMoveLabel={(id, dx, dy) => setAnnotations((xs) => xs.map((a) => (a.id === id ? { ...a, dx, dy, moved: true } : a)))}
            />
            {busy && <div className="status"><span className="spinner" /> {busy === 'caption' ? 'Writing a caption for the selection…' : 'Writing suggestions for related parts…'}</div>}
            {error && <div className="error">{error}</div>}
          </div>

          <div className="card">
            <h2>Story <span className="muted">(graph of annotations)</span></h2>
            <StoryGraph
              graph={story} version={storyVersions.length}
              onChange={(g, commit = true) => (commit ? commitStory(g) : setStory(g))}
              onUndo={storyVersions.length > 1 ? () => {
                const v = storyVersions.slice(0, -1);
                setStoryVersions(v);
                setStory(v[v.length - 1]);
              } : null}
            />
          </div>
        </section>

        <aside>
          {selectedAnnotation && (
            <div className="card">
              <AnnotationEditor
                annotation={selectedAnnotation} spec={spec}
                anchor={anchors.find((a) => a.id === selectedAnnotation.anchorId)}
                onText={(t) => setAnnotations((xs) => xs.map((a) => (a.id === selectedAnnotation.id ? { ...a, text: t } : a)))}
                onDelete={() => {
                  setAnnotations((xs) => xs.filter((a) => a.id !== selectedAnnotation.id));
                  setAnchors((xs) => xs.filter((a) => a.id !== selectedAnnotation.anchorId));
                  setStoryIds((xs) => xs.filter((x) => x !== selectedAnnotation.id));
                  setSelectedAnnotationId(null);
                }}
                onClose={() => setSelectedAnnotationId(null)}
              />
            </div>
          )}

          <div className="card">
            <h2>Selection</h2>
            <PipelineTrace spec={spec} kind={kind} rows={rows} factTypes={factTypes} sentences={sentences} />
          </div>

          {activeInsight && (
            <div className="card">
              <h2>Caption {insights.length > 1 && (
                <select value={activeInsight.id} onChange={(e) => setActiveInsightId(e.target.value)}>
                  {insights.map((i, n) => <option key={i.id} value={i.id}>selection {n + 1}</option>)}
                </select>
              )}</h2>
              <CaptionPanel
                key={activeInsight.id + activeInsight.captionVersions.length}
                insight={activeInsight} busy={!!busy}
                onEdit={(t) => setInsights((xs) => xs.map((i) => (i.id === activeInsight.id ? { ...i, captionVersions: [...i.captionVersions, t] } : i)))}
                onRegenerate={() => runProcess1(activeInsight.brush, activeInsight.id)}
                onDiscard={() => {
                  const drop = new Set(annotations.filter((a) => a.insightId === activeInsight.id).map((a) => a.anchorId));
                  setAnnotations((xs) => xs.filter((a) => a.insightId !== activeInsight.id));
                  setAnchors((xs) => xs.filter((a) => !drop.has(a.id)));
                  setInsights((xs) => xs.filter((i) => i.id !== activeInsight.id));
                  setActiveInsightId(null);
                }}
              />
            </div>
          )}

          <div className="card">
            <h2>Related parts</h2>
            <button disabled={!rows.length || !!busy} onClick={runProcess2}>Suggest related annotations</button>
            {suggestions.length > 0 && (
              <>
                <p className="muted">Tick suggestions to preview them on the chart and edit their text.</p>
                <SuggestionsPanel
                  suggestions={suggestions} selectedIds={suggestionIds}
                  onToggle={(id) => setSuggestionIds((xs) => (xs.includes(id) ? xs.filter((x) => x !== id) : [...xs, id]))}
                  onText={(id, t) => setSuggestions((xs) => xs.map((s) => (s.id === id ? { ...s, text: t } : s)))}
                />
              </>
            )}
          </div>

          <div className="card">
            <h2>Annotations <span className="muted">({annotations.length})</span></h2>
            <AnnotationList
              annotations={annotations} storyIds={storyIds} selectedId={selectedAnnotationId}
              onToggleStory={(id) => setStoryIds((xs) => (xs.includes(id) ? xs.filter((x) => x !== id) : [...xs, id]))}
              onSelect={setSelectedAnnotationId}
              onAddToStory={addToStory}
            />
          </div>
        </aside>
      </main>
    </div>
  );
}
