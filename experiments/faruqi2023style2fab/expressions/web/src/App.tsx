import { useEffect, useMemo, useState } from 'react';
import * as THREE from 'three';
import type { Label, MeshData, SegmentationResult, SegmentLabel, SessionCreated, StyleProgram } from '../../shared/types';
import { api } from './api';
import { renderComparison } from './comparison';
import { download, meshToStl, readMeshFile } from './files';
import { LABEL_COLORS, SEGMENT_PALETTE } from './three-utils';
import { Viewer, ViewerMesh } from './Viewer';

type ViewMode = 'segments' | 'labels' | 'compare';

/** One round of [model modify]~ + [tool_3 translate]: a mesh_3 version and its comparison_1. */
interface Stylization {
  version: number;
  stylePrompt: string;
  labels: SegmentLabel[];
  program: StyleProgram;
  warnings: string[];
  mesh: MeshData; // mesh_3
  maxDisplacement: number;
  comparison?: string; // comparison_1 (PNG data URL)
}

const STYLE_SUGGESTIONS = ['weathered stone with moss-like texture', 'art deco fluted ribs in gold', 'honeycomb cells', 'twisted spiral ribs, ocean blue', 'knurled grip like a tool handle'];

export function App() {
  const [samples, setSamples] = useState<string[]>([]);
  const [examplesInfo, setExamplesInfo] = useState<{ source: string; count: number }>({ source: '…', count: 0 });
  const [upAxis, setUpAxis] = useState<'y' | 'z'>('z');
  const [session, setSession] = useState<SessionCreated | null>(null); // mesh_2 + preprocessing stats
  const [segmentation, setSegmentation] = useState<SegmentationResult | null>(null); // segments, matches, auto labels
  const [segRound, setSegRound] = useState(0);
  const [labels, setLabels] = useState<SegmentLabel[]>([]); // functionality_labels_2 (human-edited)
  const [segmentCountDraft, setSegmentCountDraft] = useState(4); // segment_count_2 (process 2)
  const [stylePrompt, setStylePrompt] = useState(''); // style_prompt_1
  const [results, setResults] = useState<Stylization[]>([]);
  const [activeResult, setActiveResult] = useState<number | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>('labels');
  const [selectedSeg, setSelectedSeg] = useState<number | null>(null);
  const [hoverSeg, setHoverSeg] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.samples().then(setSamples).catch((e) => setError(e.message));
    api.examples().then((r) => setExamplesInfo({ source: r.source, count: r.examples.length })).catch(() => {});
  }, []);

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const applySegmentation = (seg: SegmentationResult) => {
    setSegmentation(seg);
    setLabels(seg.labels.map((l) => ({ ...l })));
    setSegmentCountDraft(seg.segmentCount);
    setSelectedSeg(null);
    setSegRound((r) => r + 1);
  };

  const startSession = (s: SessionCreated) => {
    setSession(s);
    setResults([]);
    setActiveResult(null);
    setViewMode('labels');
    applySegmentation(s.segmentation);
  };

  // ---- process 1, start: mesh_1 ----
  const loadSample = (name: string) => run(`Preparing and segmenting "${name}"…`, async () => startSession(await api.startFromSample(name)));
  const loadFile = (file: File) =>
    run(`Preparing and segmenting ${file.name}…`, async () => {
      const { positions } = await readMeshFile(file);
      startSession(await api.startFromUpload(file.name.replace(/\.[^.]+$/, ''), positions, upAxis));
    });
  const loadExamples = (file: File) =>
    run('Loading labelled examples…', async () => {
      const r = await api.uploadExamples(JSON.parse(await file.text()));
      setExamplesInfo(r);
    });

  // ---- process 1 [human modify]: functionality_labels_1 -> functionality_labels_2 ----
  const setLabel = (segmentId: number, label: Label) =>
    setLabels((ls) => ls.map((l) => (l.segmentId === segmentId ? { ...l, label, confidence: 1, source: label === segmentation?.labels[segmentId]?.label ? 'auto' : 'human' } : l)));
  const toggleLabel = (segmentId: number) => {
    const cur = labels.find((l) => l.segmentId === segmentId)?.label;
    setLabel(segmentId, cur === 'functional' ? 'aesthetic' : 'functional');
  };

  // ---- process 2: [human modify] segment_count -> decompose / match / assign ----
  const resegment = () =>
    run(`Re-segmenting into ${segmentCountDraft} segments…`, async () => {
      applySegmentation(await api.resegment(session!.sessionId, segmentCountDraft));
    });

  // ---- process 1 [model modify]~ then [tool_3 translate] ----
  const stylize = () =>
    run('The model is restyling the aesthetic segments…', async () => {
      const r = await api.stylize(session!.sessionId, labels, stylePrompt);
      const version = (results.at(-1)?.version ?? 0) + 1;
      const item: Stylization = { version, stylePrompt, labels: labels.map((l) => ({ ...l })), ...r };
      setBusy('Rendering comparison…');
      item.comparison = renderComparison(session!.mesh, r.mesh, `“${stylePrompt}” — ${r.program.summary}`);
      setResults((rs) => [...rs, item]);
      setActiveResult(results.length);
      setViewMode('compare');
    });

  const faceSegments = segmentation?.faceSegments;
  const labelOf = useMemo(() => new Map(labels.map((l) => [l.segmentId, l.label])), [labels]);
  const active = activeResult !== null ? results[activeResult] : null;

  const viewerMeshes: ViewerMesh[] = useMemo(() => {
    if (!session || !faceSegments) return [];
    const highlight = selectedSeg ?? hoverSeg;
    const colorCache = new Map<string, THREE.Color>();
    const col = (hex: string, hi: boolean) => {
      const k = hex + hi;
      let c = colorCache.get(k);
      if (!c) {
        c = new THREE.Color(hex);
        if (hi) c.lerp(new THREE.Color('#ffffff'), 0.35);
        colorCache.set(k, c);
      }
      return c;
    };
    const base = `${session.sessionId}-${segRound}-${highlight}`;
    if (viewMode === 'compare' && active) {
      return [
        { key: `${session.sessionId}-orig`, data: session.mesh, faceColor: () => col('#c4c8cf', false), caption: 'Original (mesh_2)' },
        { key: `${session.sessionId}-v${active.version}`, data: active.mesh, caption: `Stylized v${active.version} (mesh_3)` },
      ];
    }
    if (viewMode === 'segments') {
      return [{ key: `${base}-seg`, data: session.mesh, faceColor: (f) => col(SEGMENT_PALETTE[faceSegments[f] % SEGMENT_PALETTE.length], faceSegments[f] === highlight) }];
    }
    const labelKey = labels.map((l) => l.label[0]).join('');
    return [{ key: `${base}-lab-${labelKey}`, data: session.mesh, faceColor: (f) => col(LABEL_COLORS[labelOf.get(faceSegments[f]) ?? 'functional'], faceSegments[f] === highlight) }];
  }, [session, faceSegments, viewMode, active, labels, labelOf, selectedSeg, hoverSeg, segRound]);

  const onPick = (meshIndex: number, face: number) => {
    if (!faceSegments || viewMode === 'compare' || meshIndex !== 0) return;
    const s = faceSegments[face];
    if (viewMode === 'labels') toggleLabel(s);
    setSelectedSeg(s);
  };

  const changed = labels.filter((l) => l.source === 'human').length;
  const aestheticCount = labels.filter((l) => l.label === 'aesthetic').length;

  return (
    <div className="app">
      <header>
        <h1>System X</h1>
        <span className="subtitle">Restyle 3D-printable models without breaking their functional parts</span>
        {busy && <span className="busy"><span className="spinner" /> {busy}</span>}
      </header>

      <aside className="left">
        <section>
          <h2>1 · Model</h2>
          <label className="field">Sample
            <select value="" onChange={(e) => e.target.value && loadSample(e.target.value)} disabled={!!busy}>
              <option value="">Choose a sample…</option>
              {samples.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
          <label className="field">Upload STL / OBJ / PLY
            <input type="file" accept=".stl,.obj,.ply" disabled={!!busy} onChange={(e) => e.target.files?.[0] && loadFile(e.target.files[0])} />
          </label>
          <div className="row small">
            Up axis of the file:
            <button className={upAxis === 'z' ? 'chip on' : 'chip'} onClick={() => setUpAxis('z')}>Z (printing)</button>
            <button className={upAxis === 'y' ? 'chip on' : 'chip'} onClick={() => setUpAxis('y')}>Y</button>
          </div>
          <details className="small">
            <summary>Labelled examples: {examplesInfo.count} ({examplesInfo.source})</summary>
            <p>Segments are labelled by matching them against these examples. Upload a JSON array of <code>{'{id, source, part, features[10], label}'}</code> to replace them.</p>
            <input type="file" accept=".json" onChange={(e) => e.target.files?.[0] && loadExamples(e.target.files[0])} />
            <div className="row">
              <button onClick={() => run('Resetting examples…', async () => setExamplesInfo(await api.resetExamples()))}>Use built-in</button>
              <button onClick={async () => { const r = await api.examples(); download(new Blob([JSON.stringify(r.examples, null, 1)]), 'labeled_examples.json'); }}>Download</button>
            </div>
          </details>
          {session && (
            <details className="small">
              <summary>Prepared mesh: {session.stats.faces.toLocaleString()} faces</summary>
              <ul>{session.stats.operations.map((o) => <li key={o}>{o}</li>)}</ul>
            </details>
          )}
        </section>

        {segmentation && session && (
          <section>
            <h2>2 · Segmentation</h2>
            <p className="small">
              Estimated <b>{segmentation.suggestedSegmentCount}</b> segments from the spectral eigengap
              {segmentation.segmentCount !== segmentation.suggestedSegmentCount && <> · showing <b>{segmentation.segmentCount}</b></>}.
            </p>
            <Eigengap values={segmentation.eigenvalues} k={segmentation.segmentCount} />
            <label className="field">Number of segments: <b>{segmentCountDraft}</b>
              <input type="range" min={2} max={16} value={segmentCountDraft} onChange={(e) => setSegmentCountDraft(Number(e.target.value))} />
            </label>
            <button onClick={resegment} disabled={!!busy || segmentCountDraft === segmentation.segmentCount}>Re-segment &amp; relabel</button>
            {changed > 0 && <p className="small warn">Re-segmenting discards your {changed} label edit(s).</p>}
          </section>
        )}

        {segmentation && session && (
          <section>
            <h2>3 · Style</h2>
            <textarea rows={4} placeholder="Describe the style, e.g. “carved driftwood with deep grooves”" value={stylePrompt} onChange={(e) => setStylePrompt(e.target.value)} />
            <div className="suggestions">
              {STYLE_SUGGESTIONS.map((s) => <button key={s} className="chip" onClick={() => setStylePrompt(s)}>{s}</button>)}
            </div>
            <button className="primary" onClick={stylize} disabled={!!busy || !stylePrompt.trim() || aestheticCount === 0}>
              {results.length ? 'Stylize again' : 'Stylize'}
            </button>
            {aestheticCount === 0 && <p className="small warn">Mark at least one segment as aesthetic — only aesthetic segments are restyled.</p>}
            <p className="small muted">Only segments labelled aesthetic change; functional segments keep their exact geometry.</p>
          </section>
        )}
        {error && <div className="error">{error}</div>}
      </aside>

      <main>
        {session ? (
          <>
            <div className="toolbar">
              <button className={viewMode === 'labels' ? 'chip on' : 'chip'} onClick={() => setViewMode('labels')}>Functionality labels</button>
              <button className={viewMode === 'segments' ? 'chip on' : 'chip'} onClick={() => setViewMode('segments')}>Segments</button>
              <button className={viewMode === 'compare' ? 'chip on' : 'chip'} disabled={!active} onClick={() => setViewMode('compare')}>Compare</button>
              <span className="hint">
                {viewMode === 'labels' && <>Click a segment to toggle <i style={{ color: LABEL_COLORS.functional }}>functional</i> / <i style={{ color: LABEL_COLORS.aesthetic }}>aesthetic</i></>}
                {viewMode === 'segments' && 'Click a segment to inspect its matches'}
                {viewMode === 'compare' && 'Original and stylized share the same camera'}
              </span>
            </div>
            <Viewer meshes={viewerMeshes} onPick={onPick} onHover={(_m, f) => setHoverSeg(f === null || !faceSegments ? null : faceSegments[f])} />
          </>
        ) : (
          <div className="empty">
            <h2>Load a model to begin</h2>
            <p>Pick a sample or upload a mesh. It is cleaned up, split into segments and every segment is labelled
              functional or aesthetic by comparing it with labelled examples. Correct the labels, describe a style, and
              the model restyles only the aesthetic parts.</p>
          </div>
        )}
      </main>

      <aside className="right">
        {segmentation && (
          <section>
            <h2>Segments <span className="muted small">{labels.length} · {aestheticCount} aesthetic{changed ? ` · ${changed} edited` : ''}</span></h2>
            <ul className="segments">
              {segmentation.segments.map((s) => {
                const l = labels.find((x) => x.segmentId === s.id)!;
                const auto = segmentation.labels[s.id];
                const m = segmentation.matches[s.id];
                return (
                  <li key={s.id} className={selectedSeg === s.id ? 'sel' : ''} onMouseEnter={() => setHoverSeg(s.id)} onMouseLeave={() => setHoverSeg(null)}>
                    <div className="row" onClick={() => setSelectedSeg(selectedSeg === s.id ? null : s.id)}>
                      <span className="swatch" style={{ background: SEGMENT_PALETTE[s.id % SEGMENT_PALETTE.length] }} />
                      <b>#{s.id}</b>
                      <span className="muted">{(s.areaFraction * 100).toFixed(1)}%</span>
                      <span className="grow" />
                      <div className="toggle" onClick={(e) => e.stopPropagation()}>
                        {(['functional', 'aesthetic'] as const).map((lab) => (
                          <button key={lab} className={l.label === lab ? `on ${lab}` : ''} onClick={() => setLabel(s.id, lab)}>{lab}</button>
                        ))}
                      </div>
                    </div>
                    <div className="small muted">
                      auto: {auto.label} ({Math.round(auto.confidence * 100)}%){l.source === 'human' && <b className="edited"> · edited</b>}
                    </div>
                    {selectedSeg === s.id && (
                      <table className="matches">
                        <thead><tr><th>Nearest labelled examples</th><th>label</th><th>dist</th></tr></thead>
                        <tbody>
                          {m.neighbors.map((n) => (
                            <tr key={n.exampleId}><td>{n.source} · {n.part}</td><td style={{ color: LABEL_COLORS[n.label] }}>{n.label}</td><td>{n.distance.toFixed(2)}</td></tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {results.length > 0 && (
          <section>
            <h2>Results</h2>
            <ul className="results">
              {results.map((r, i) => (
                <li key={r.version} className={activeResult === i ? 'sel' : ''} onClick={() => { setActiveResult(i); setViewMode('compare'); }}>
                  <div className="row"><b>v{r.version}</b><span className="grow ellipsis">“{r.stylePrompt}”</span></div>
                  {activeResult === i && (
                    <>
                      <p className="small">{r.program.summary}</p>
                      {r.warnings.map((w) => <p key={w} className="small warn">{w}</p>)}
                      <ul className="program small">
                        {r.program.segments.map((s) => (
                          <li key={s.segmentId}>
                            <span className="swatch" style={{ background: s.color }} /> #{s.segmentId}:{' '}
                            {s.layers.map((l) => `${l.pattern} (amp ${l.amplitude.toFixed(2)}, freq ${l.frequency.toFixed(0)}, ${l.axis})`).join(' + ') || 'colour only'}
                          </li>
                        ))}
                      </ul>
                      <p className="small muted">Max relief {r.maxDisplacement.toFixed(2)} units · smoothing {r.program.smoothing}</p>
                      {r.comparison && <img className="comparison" src={r.comparison} alt={`comparison v${r.version}`} />}
                      <div className="row">
                        <button onClick={(e) => { e.stopPropagation(); download(meshToStl(r.mesh, session!.scale), `${session!.name}-styled-v${r.version}.stl`); }}>Download STL</button>
                        {r.comparison && <button onClick={(e) => { e.stopPropagation(); download(r.comparison!, `${session!.name}-comparison-v${r.version}.png`); }}>Download comparison</button>}
                        <button onClick={(e) => { e.stopPropagation(); setStylePrompt(r.stylePrompt); }}>Reuse prompt</button>
                      </div>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}
      </aside>
    </div>
  );
}

/** segment_count: eigenvalues of the patch-graph Laplacian, with the chosen gap highlighted. */
function Eigengap({ values, k }: { values: number[]; k: number }) {
  const shown = values.slice(0, 17);
  const max = Math.max(...shown, 1e-9);
  return (
    <div className="eigen" title="Smallest eigenvalues of the normalised Laplacian; the segment count sits before the largest gap.">
      {shown.map((v, i) => (
        <div key={i} className={i < k ? 'bar in' : 'bar'} style={{ height: `${4 + (v / max) * 46}px` }} title={`λ${i} = ${v.toExponential(2)}`} />
      ))}
    </div>
  );
}
