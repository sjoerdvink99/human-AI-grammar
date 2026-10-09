import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Box,
  Component,
  ComponentClass,
  Element,
  FeatureVector,
  HEIGHT,
  Mask,
  MatchScores,
  ModelParams,
  Prototype,
  Raster,
  SelectedMatch,
  Source,
  SOURCES,
  Tile,
  WIDTH,
} from '../shared/types';
import {
  binarize,
  composeElements,
  decomposeElement,
  elementFeatures,
  extractComponents,
  renderTiles,
  selectMatches,
  selectParts,
  selectReplacement,
  translateSource,
} from '../shared/pipeline';
import { executePrototype } from '../shared/execute';
import { api } from './api';
import { SketchCanvas, SketchHandle } from './SketchCanvas';
import { ModelPanel } from './ModelPanel';
import { TileEdit, TileGallery } from './TileGallery';
import { PrototypeView } from './PrototypeView';
import { StageView } from './StageView';
import { CLASS_COLORS } from './colors';
import { strokeBoxes } from './canvasUtil';

/** Everything process 2 produced in one recognition round. */
export interface Run {
  r6: Raster;
  r7: Mask;
  r8: Component[];
  r9: FeatureVector[];
  r10: Element[];
  r11: MatchScores[];
  r12: SelectedMatch[];
  r13: Tile[];
}

const SOURCE_LABEL: Record<Source, string> = { drawing: 'My drawing', photo: 'Photo', both: 'Both layers' };

export function App() {
  const [tab, setTab] = useState<'studio' | 'model'>('studio');
  const [model, setModel] = useState<ModelParams | null>(null); // r2
  const sketch = useRef<SketchHandle>(null);
  const [source, setSource] = useState<Source>('both'); // r5
  const [locked, setLocked] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [edits, setEdits] = useState<Record<string, TileEdit>>({});
  const [prototypes, setPrototypes] = useState<Prototype[]>([]); // r14 versions, kept across rounds
  const [shown, setShown] = useState<number | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const round = useRef(0);

  useEffect(() => {
    api.getModel().then(setModel).catch(() => setModel(null));
  }, []);

  /** [tool_3 execute]: run the effective tiles as a prototype and keep the new version. */
  const execute = useCallback((tiles: Tile[], editState: Record<string, TileEdit>, label: string) => {
    const effective = tiles.flatMap((t) => {
      const e = editState[t.id];
      if (e?.split && e.split.result.parts.length) return e.split.result.parts;
      return [e?.retype ?? t];
    });
    const p: Prototype = { version: 0, label, html: executePrototype(effective), createdAt: new Date().toISOString() };
    setPrototypes((prev) => {
      const next = [...prev, { ...p, version: prev.length + 1 }];
      setShown(next.length - 1);
      return next;
    });
  }, []);

  // ---------------------------------------------------------------- process 2
  const recognize = async () => {
    if (!sketch.current) return;
    setError(null);
    try {
      setStatus('Translating the sketch layers…');
      const r3 = sketch.current.drawing();
      const r4 = sketch.current.photo();
      const r6 = translateSource(r3, r4, source); // [tool_1 translate]
      const r7 = binarize(r6); // [tool_2 modify]
      const { components: r8, features: r9 } = extractComponents(r7); // [tool_2 extract]
      const r10 = composeElements(r8, WIDTH); // [tool_2 compose]
      if (r10.length === 0) throw new Error('No ink found in the selected source. Draw something or pick another source.');
      setStatus(`Matching ${r10.length} elements with the trained model…`);
      const r11 = await api.match(
        r10.map((e) => ({ id: e.id, box: e.box, features: elementFeatures(e, r8, WIDTH, HEIGHT) })),
      ); // [model match]
      const r12 = selectMatches(r11); // [tool_2 select]
      const r13 = renderTiles(r10, r12, r7); // [tool_2 modify]
      round.current += 1;
      setRun({ r6, r7, r8, r9, r10, r11, r12, r13 });
      setEdits({});
      setLocked(true);
      execute(r13, {}, `Round ${round.current} · recognized ${r13.length} of ${r10.length}`); // [tool_3 execute]
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setStatus(null);
    }
  };

  // process 2, [human modify]: back to r3 + r4 + r2 — the sketch becomes editable again.
  const editAgain = () => setLocked(false);

  // ---------------------------------------------------------------- process 3
  const retype = (tileId: string, cls: ComponentClass) => {
    if (!run) return;
    const r16 = selectReplacement(run.r13, { tileId, cls }); // r15 -> [tool_2 select] -> r16
    const next = { ...edits, [tileId]: { retype: r16 } };
    setEdits(next);
    execute(run.r13, next, `#${r16.elementId} → ${cls}`); // [tool_3 execute] -> r14_2
  };

  // ---------------------------------------------------------------- process 4
  const split = (tileId: string, box: Box) => {
    if (!run) return;
    const base = edits[tileId]?.retype ? [edits[tileId].retype!] : run.r13;
    const r18 = decomposeElement(base, { tileId, box }); // r17 -> [tool_2 decompose] -> r18*
    const r19 = selectParts(r18, tileId); // [tool_2 select] -> r19
    const next = { ...edits, [tileId]: { ...edits[tileId], split: { parts: r18, result: r19 } } };
    setEdits(next);
    const tile = run.r13.find((t) => t.id === tileId)!;
    execute(run.r13, next, r19.parts.length > 1 ? `#${tile.elementId} split into ${r19.parts.length}` : `#${tile.elementId}: nothing to split`); // [tool_3 execute] -> r14_3
  };

  const reset = (tileId: string) => {
    if (!run) return;
    const next = { ...edits };
    delete next[tileId];
    setEdits(next);
    execute(run.r13, next, `#${tileId.slice(1)} reset`);
  };

  const overlay = useCallback(
    (c: HTMLCanvasElement) => {
      if (!run) return;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fillRect(0, 0, c.width, c.height);
      for (const t of run.r13) {
        const e = edits[t.id];
        const cls = e?.retype?.cls ?? t.cls;
        strokeBoxes(c, [t.box], CLASS_COLORS[cls], [`#${t.elementId} ${cls}`]);
        if (t.id === hover) {
          ctx.fillStyle = CLASS_COLORS[cls] + '33';
          ctx.fillRect(t.box.x - 2, t.box.y - 2, t.box.w + 4, t.box.h + 4);
        }
      }
      const unmatched = run.r10.filter((e) => !run.r12.some((m) => m.elementId === e.id));
      ctx.setLineDash([4, 4]);
      strokeBoxes(c, unmatched.map((e) => e.box), '#999', unmatched.map((e) => `#${e.id} ?`));
      ctx.setLineDash([]);
    },
    [run, edits, hover],
  );

  return (
    <div className="app">
      <nav className="topbar">
        <h1>Sketch → Prototype</h1>
        <button className={tab === 'studio' ? 'tab on' : 'tab'} onClick={() => setTab('studio')}>Studio</button>
        <button className={tab === 'model' ? 'tab on' : 'tab'} onClick={() => setTab('model')}>
          Model {model ? '✓' : '(untrained)'}
        </button>
      </nav>

      {tab === 'model' && <ModelPanel model={model} onTrained={setModel} />}

      {tab === 'studio' && (
        <main className="studio">
          <section className="card">
            <header>
              <h2>Sketch <code>r3 + r4</code></h2>
              <span className="grow" />
              {/* process 2: [human specify] -> r5 */}
              <div className="segmented" title="Which layer(s) to recognize (r5)">
                {SOURCES.map((s) => (
                  <button key={s} className={source === s ? 'on' : ''} disabled={locked} onClick={() => setSource(s)}>
                    {SOURCE_LABEL[s]}
                  </button>
                ))}
              </div>
              {locked ? (
                <button className="primary" onClick={editAgain}>✎ Edit sketch again</button>
              ) : (
                <button className="primary" disabled={!!status || !model} onClick={recognize} title={model ? '' : 'Train the model first'}>
                  {status ? 'Working…' : 'Recognize ▶'}
                </button>
              )}
            </header>
            {!model && <div className="warn">No trained model yet. Open the <a onClick={() => setTab('model')}>Model</a> tab and train one.</div>}
            {status && <div className="progress">{status}</div>}
            {error && <div className="error">{error}</div>}
            <SketchCanvas ref={sketch} locked={locked} overlay={overlay} />
            {locked && <p className="muted small">Locked while you review the result. Press “Edit sketch again” to change it and recognize again.</p>}
          </section>

          <section className="card">
            <header>
              <h2>Prototype <code>r14</code></h2>
            </header>
            <PrototypeView prototypes={prototypes} shown={shown} onShow={setShown} />
          </section>

          {run && (
            <section className="card wide">
              <header>
                <h2>Pipeline</h2>
                <span className="muted">translate → binarize → extract → compose</span>
              </header>
              <StageView run={run} />
            </section>
          )}

          {run && (
            <section className="card wide">
              <header>
                <h2>Components <code>r13</code></h2>
                <span className="muted">Change a type from its menu · drag on a sketch crop to select a region, then split it</span>
              </header>
              <TileGallery
                tiles={run.r13}
                scores={run.r11}
                edits={edits}
                highlight={hover}
                onHover={setHover}
                onRetype={retype}
                onSplit={split}
                onReset={reset}
              />
            </section>
          )}
        </main>
      )}
    </div>
  );
}
