import { useCallback, useMemo, useRef, useState } from 'react';
import { initialViewSpec, makeBookmarks, makeFeatures, makeReadings, makeTerrain } from './data/terrain';
import type {
  Bookmark,
  BookmarkQuery,
  BookmarkScore,
  BookmarkSelection,
  BrushSelection,
  CommandSelection,
  NavigationGesture,
  PointInstruction,
  ReadingSelection,
  ViewSettingsInstruction,
  ViewSpec,
} from './design/types';
import {
  applyCommand,
  applySettings,
  assignScores,
  executeNavigation,
  extractCommand,
  extractContours,
  focusRegion,
  focusSite,
  queryBookmarks,
  refineBookmarks,
  selectBest,
  selectReading,
  selectRegionAt,
  zoomToSelection,
} from './tools/tool1';
import { MapView, type MapMode, type MapViewHandle } from './components/MapView';
import { SettingsPanel } from './components/SettingsPanel';
import { VoicePanel } from './components/VoicePanel';
import { BookmarkPanel, ContourPanel, ExportPanel, ReadingsPanel, RecommendPanel } from './components/Panels';
import { OverlayPanel } from './components/OverlayPanel';

interface Trace {
  process: string;
  steps: string[];
}

export default function App() {
  // r1 (artifact spatial) and the fixed collections that start P6 and P7.
  const terrain = useMemo(() => makeTerrain(), []);
  const r12 = useMemo(() => makeReadings(terrain), [terrain]);
  const r15 = useMemo(() => makeFeatures(terrain), [terrain]);
  const initial = useMemo(() => initialViewSpec(terrain), [terrain]);

  // r2 (artifact record): every version is kept; the last one is current.
  const [r2History, setR2History] = useState<ViewSpec[]>([initial]);
  const coalesceRef = useRef<string | null>(null);
  const r2 = r2History[r2History.length - 1];
  const [trace, setTrace] = useState<Trace | null>(null);

  const commitR2 = useCallback((next: ViewSpec | ((prev: ViewSpec) => ViewSpec), t: Trace, coalesceKey: string | null = null) => {
    setR2History((h) => {
      const v = typeof next === 'function' ? next(h[h.length - 1]) : next;
      if (coalesceKey && coalesceRef.current === coalesceKey) return [...h.slice(0, -1), v];
      return [...h.slice(-49), v];
    });
    coalesceRef.current = coalesceKey;
    setTrace(t);
  }, []);

  const [mode, setMode] = useState<MapMode>('navigate');
  const [tab, setTab] = useState<'map' | 'overlay'>('map');
  const mapRef = useRef<MapViewHandle>(null);

  // Contours (r24) for the main view's contour layer and for P11's overview.
  const layerContours = useMemo(() => extractContours(terrain, 200), [terrain]);
  const [interval, setIntervalM] = useState(100);
  const r24 = useMemo(() => extractContours(terrain, interval), [terrain, interval]);

  // ── P1
  const onSettings = (r3: ViewSettingsInstruction) => {
    const next = applySettings(r2, r3);
    commitR2(next, { process: 'P1', steps: ['human specify → r3', 'tool_1 modify → r2', 'tool_1 translate → r4'] });
  };

  // ── P2
  const onBrush = (r5: BrushSelection) => {
    commitR2(zoomToSelection(terrain, r2, r5), {
      process: 'P2',
      steps: [`human select → r5 [${r5.x0.toFixed(0)},${r5.y0.toFixed(0)} → ${r5.x1.toFixed(0)},${r5.y1.toFixed(0)}]`, 'tool_1 modify → r2', 'tool_1 translate → r4'],
    });
  };

  // ── P3
  const onPoint = (r6: PointInstruction) => {
    const r7 = selectRegionAt(terrain, r6);
    if (!r7) return;
    commitR2(focusRegion(terrain, r2, r7), {
      process: 'P3',
      steps: [`human specify → r6 (${r6.x.toFixed(0)}, ${r6.y.toFixed(0)})`, `tool_1 select → r7 ${r7.kind}, ${r7.cells} cells`, 'tool_1 modify → r2', 'tool_1 translate → r4'],
    });
  };

  // ── P4
  const [voice, setVoice] = useState<{ r9: string; r10: CommandSelection | null } | null>(null);
  const onTranscript = (r9: string, spoken: boolean) => {
    const head = spoken ? ['human specify → r8', `tool_2 translate → r9 “${r9}”`] : [`typed fallback → r9 “${r9}”`];
    const r10 = extractCommand(r9, terrain);
    setVoice({ r9, r10 });
    if (!r10) {
      setTrace({ process: 'P4', steps: [...head, 'tool_1 extract → (no command)'] });
      return;
    }
    commitR2(applyCommand(terrain, r2, r10, initial), {
      process: 'P4',
      steps: [...head, `tool_1 extract → r10 ${r10.action}`, 'tool_1 modify → r2', 'tool_1 translate → r4'],
    });
  };

  // ── P5
  const onNavigate = (r11: NavigationGesture, continuous: boolean) => {
    commitR2(
      (prev) => executeNavigation(terrain, prev, r11),
      { process: 'P5', steps: [r11.zoomFactor !== 1 ? 'human specify → r11 (wheel zoom)' : 'human specify → r11 (drag pan)', 'tool_1 execute → r2', 'tool_1 translate → r4'] },
      continuous ? 'P5' : null,
    );
  };

  // ── P6
  const [r13, setR13] = useState<ReadingSelection | null>(null);
  const onReading = (c: 'max' | 'min') => {
    const sel = selectReading(r12, c);
    if (!sel) return;
    setR13(sel);
    commitR2(focusSite(terrain, r2, sel), { process: 'P6', steps: [`tool_1 select → r13 (${c})`, 'tool_1 modify → r2', 'tool_1 translate → r4'] });
  };

  // ── P7
  const [r14, setR14] = useState<Bookmark[]>(() => makeBookmarks(terrain));
  const [r16, setR16] = useState<BookmarkScore[] | null>(null);
  const [r17, setR17] = useState<BookmarkSelection | null>(null);
  const [showingBookmark, setShowingBookmark] = useState<Bookmark | null>(null);
  const onRecommend = () => {
    const scores = assignScores(terrain, r14, r15);
    const best = selectBest(scores, 'highest feature score');
    if (!best) return;
    const r14_2 = refineBookmarks(terrain, r14, best, scores, r15);
    const r18 = selectBest(
      r14_2.map((b) => ({ bookmarkId: b.id, score: b.score ?? 0 })),
      'best after refinement',
    );
    setR16(scores);
    setR17(best);
    setR14(r14_2);
    if (r18) {
      setSelected({ ...r18, by: 'P7' });
      setShowingBookmark(r14_2.find((b) => b.id === r18.bookmarkId) ?? null);
      setTab('map');
    }
    setTrace({ process: 'P7', steps: ['tool_1 assign → r16', 'tool_1 select → r17', 'tool_1 modify → r14_2', 'tool_1 select → r18', 'tool_1 translate → r4'] });
  };

  // ── P8 / P9 (shared r18/r19 → r20 preview)
  const [selected, setSelected] = useState<(BookmarkSelection & { by: 'P7' | 'P8' | 'P9' }) | null>(null);
  const onHumanSelect = (r19: BookmarkSelection) => {
    setSelected({ ...r19, by: 'P8' });
    setTrace({ process: 'P8', steps: ['human select → r19', 'tool_1 translate → r20'] });
  };
  const onQuery = (r21: BookmarkQuery): boolean => {
    const r18 = queryBookmarks(terrain, r14, r21);
    if (r18) setSelected({ ...r18, by: 'P9' });
    setTrace({ process: 'P9', steps: ['r21 query', r18 ? 'tool_1 select → r18' : 'tool_1 select → (no match)', r18 ? 'tool_1 translate → r20' : ''].filter(Boolean) });
    return !!r18;
  };

  return (
    <div className="app">
      <header>
        <h1>System X <span className="muted">· terrain explorer</span></h1>
        <nav className="tabs">
          <button className={tab === 'map' ? 'active' : ''} onClick={() => setTab('map')}>Map</button>
          <button className={tab === 'overlay' ? 'active' : ''} onClick={() => setTab('overlay')}>Overlay registration</button>
        </nav>
        {trace && (
          <div className="trace-bar" title="Last process run, in design notation">
            <b>{trace.process}</b> {trace.steps.join('  →  ')}
          </div>
        )}
      </header>

      <aside className="left">
        <section>
          <h2>View settings <span className="pid">P1</span></h2>
          <SettingsPanel spec={r2} onApply={onSettings} />
        </section>
        <section>
          <h2>Voice command <span className="pid">P4</span></h2>
          <VoicePanel onTranscript={onTranscript} last={voice} />
        </section>
        <section>
          <h2>Site readings <span className="pid">P6</span></h2>
          <ReadingsPanel terrain={terrain} readings={r12} last={r13} onSelect={onReading} />
        </section>
      </aside>

      <main>
        {tab === 'map' ? (
          <>
            <div className="toolbar">
              <span className="small muted">Map tool:</span>
              <button className={mode === 'navigate' ? 'active' : ''} onClick={() => setMode('navigate')} title="Drag to pan, wheel to zoom (P5)">✋ Navigate <span className="pid">P5</span></button>
              <button className={mode === 'brush' ? 'active' : ''} onClick={() => setMode('brush')} title="Drag a rectangle to zoom to it (P2). Shortcut: shift-drag">▭ Brush zoom <span className="pid">P2</span></button>
              <button className={mode === 'landform' ? 'active' : ''} onClick={() => setMode('landform')} title="Click a slope to find the hill or basin it belongs to (P3). Shortcut: alt-click">⛰ Landform <span className="pid">P3</span></button>
              <span className="spacer" />
              <span className="small muted">r2 version {r2History.length} · {r2.origin}</span>
            </div>
            <MapView
              ref={mapRef}
              terrain={terrain}
              spec={r2}
              contours={layerContours}
              mode={mode}
              showingBookmark={showingBookmark}
              onBrush={onBrush}
              onPoint={onPoint}
              onNavigate={onNavigate}
              onLeaveBookmark={() => setShowingBookmark(null)}
            />
          </>
        ) : (
          <OverlayPanel terrain={terrain} style={r2} />
        )}
      </main>

      <aside className="right">
        <section>
          <h2>Saved views <span className="pid">P8 · P9</span></h2>
          <BookmarkPanel terrain={terrain} bookmarks={r14} style={r2} selected={selected} onHumanSelect={onHumanSelect} onQuery={onQuery} />
        </section>
        <section>
          <h2>Recommend view <span className="pid">P7</span></h2>
          <RecommendPanel terrain={terrain} bookmarks={r14} scores={r16} r17={r17} onRun={onRecommend} />
        </section>
        <section>
          <h2>Contour overview <span className="pid">P11</span></h2>
          <ContourPanel terrain={terrain} interval={interval} setInterval={setIntervalM} contours={r24} view={r2} />
        </section>
        <section>
          <h2>Export <span className="pid">P10</span></h2>
          <ExportPanel getCanvas={() => mapRef.current?.canvas ?? null} terrain={terrain} spec={r2} />
        </section>
      </aside>
    </div>
  );
}
