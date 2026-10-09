import { useCallback, useMemo, useRef, useState } from 'react';
import type { EditGesture, Layout, LayoutConstraint, Point, Region, SketchReshape, StoryScript, StyleLayer } from './shared/types.ts';
import { parseStoryScript } from './shared/script.ts';
import { optimizeLayout } from './shared/optimizer.ts';
import { describeConstraint, gestureToConstraints, mergeConstraints } from './shared/gestures.ts';
import { charactersInRegion } from './shared/sketch.ts';
import { SAMPLES } from './samples.ts';
import { StorylineView, type Tool } from './components/StorylineView.tsx';
import { AgentPanel } from './components/AgentPanel.tsx';
import { SuggestionGallery, type Suggestion } from './components/SuggestionGallery.tsx';
import { StylePanel, type PlaceSettings } from './components/StylePanel.tsx';

type Stage = 'shape' | 'suggest' | 'refine';

const emptyStyle = (): StyleLayer => ({ lineStyles: {}, relationships: [], icons: [], images: [], texts: [], background: '#fffdf8', showSceneBoxes: true });
const uid = () => Math.random().toString(36).slice(2, 9);

function download(name: string, data: string | Blob, type = 'application/octet-stream') {
  const blob = typeof data === 'string' ? new Blob([data], { type }) : data;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export default function App() {
  // ---- story_script_1 ----
  const [scriptSource, setScriptSource] = useState(SAMPLES[0].source);
  const [script, setScript] = useState<StoryScript>(() => parseStoryScript(SAMPLES[0].source));
  const [scriptError, setScriptError] = useState<string | null>(null);
  const [editingScript, setEditingScript] = useState(false);

  // ---- process 1 state ----
  const initialLayout = useMemo(() => optimizeLayout(script, [], { label: 'Initial layout', id: 'initial' }), [script]); // tool execute
  const [userConstraints, setUserConstraints] = useState<LayoutConstraint[]>([]); // layout_constraint (accumulated)
  const [userReshapes, setUserReshapes] = useState<SketchReshape[]>([]);
  const userLayout = useMemo( // user_layout_1 (constraints only) / user_layout_2 (after sketch reshapes)
    () => optimizeLayout(script, userConstraints, { label: 'Your layout', id: 'user', reshapes: userReshapes }),
    [script, userConstraints, userReshapes],
  );
  const [region, setRegion] = useState<Region | null>(null); // region_1
  const [sketchedPath, setSketchedPath] = useState<Point[] | null>(null); // sketched_path_1
  const regionChars = useMemo(() => (region ? charactersInRegion(userLayout, region) : []), [region, userLayout]);

  // ---- process 2 state ----
  const [actionLimit, setActionLimit] = useState(15);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]); // suggested_layouts_1*
  const [agentRunning, setAgentRunning] = useState(false);
  const [agentError, setAgentError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // ---- process 3 state ----
  const [chosen, setChosen] = useState<Suggestion | null>(null); // chosen_layout_1
  const [refineConstraints, setRefineConstraints] = useState<LayoutConstraint[]>([]); // refinement_constraint
  const refinedLayout = useMemo(
    () => (chosen ? optimizeLayout(script, mergeConstraints(chosen.layout.constraints, refineConstraints), { label: 'Refined layout', id: 'refined' }) : null),
    [script, chosen, refineConstraints],
  );
  const [style, setStyleState] = useState<StyleLayer>(emptyStyle); // final_storyline = refined_layout + style
  const setStyle = useCallback((f: (s: StyleLayer) => StyleLayer) => setStyleState(f), []);
  const [selectedChar, setSelectedChar] = useState<string | null>(null);
  const [selectedMark, setSelectedMark] = useState<string | null>(null);
  const [pendingRel, setPendingRel] = useState<{ a: string; t: number } | null>(null);
  const [place, setPlace] = useState<PlaceSettings>({ icon: '⭐', iconSize: 24, text: 'Annotation', textSize: 14, textColor: '#333333', image: null, relKind: 'twine' });

  const [stage, setStage] = useState<Stage>('shape');
  const [tool, setTool] = useState<Tool>('reorder');
  const [flash, setFlash] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const nameOf = (id: string) => script.characters.find((c) => c.id === id)?.name ?? id;
  const say = (m: string) => {
    setFlash(m);
    setTimeout(() => setFlash((f) => (f === m ? null : f)), 3500);
  };

  // ---------- script loading ----------
  const loadScript = (src: string) => {
    try {
      const s = parseStoryScript(src);
      abortRef.current?.abort();
      setScript(s);
      setScriptSource(src);
      setScriptError(null);
      setUserConstraints([]);
      setUserReshapes([]);
      setRegion(null);
      setSketchedPath(null);
      setSuggestions([]);
      setChosen(null);
      setRefineConstraints([]);
      setStyleState(emptyStyle());
      setStage('shape');
      setEditingScript(false);
    } catch (e) {
      setScriptError((e as Error).message);
    }
  };

  // ---------- process 1: gesture -> constraint -> optimize ----------
  const onEditGesture = (g: EditGesture) => {
    const cons = gestureToConstraints(g, userLayout); // tool translate
    if (!cons.length) return say('That gesture did not change any constraint.');
    setUserConstraints((prev) => mergeConstraints(prev, cons)); // tool execute happens in useMemo
  };
  const applyReshape = () => {
    // human modify: user_layout_1 -> user_layout_2
    if (!region || !sketchedPath || !regionChars.length) return;
    setUserReshapes((r) => [...r, { region, path: sketchedPath, characters: regionChars }]);
    setRegion(null);
    setSketchedPath(null);
    setTool('region');
  };

  // ---------- process 2: agent loop ----------
  const runAgent = async () => {
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setAgentRunning(true);
    setAgentError(null);
    setSuggestions([]);
    setChosen(null);
    setRefineConstraints([]);
    const user = userLayout; // user_layout_2 (snapshot)
    let reference: Layout = initialLayout; // first step compares initial_layout with user_layout
    try {
      for (let step = 1; step <= actionLimit; step++) {
        const res = await fetch('/api/agent/select-action', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ script, reference, user, step, limit: actionLimit }),
          signal: ctrl.signal,
        });
        const body = await res.json();
        if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
        const action = body.action; // layout_action_n (validated on the server)
        const candidate = optimizeLayout(script, mergeConstraints(reference.constraints, [action]), { label: `Suggestion ${step}` }); // tool execute
        setSuggestions((prev) => [...prev, { layout: candidate, action, step }]); // collect into suggested_layouts
        reference = candidate; // candidate_layout feeds the next model select
      }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setAgentError((e as Error).message);
    } finally {
      setAgentRunning(false);
      abortRef.current = null;
    }
  };

  // ---------- process 3 ----------
  const choose = (s: Suggestion) => {
    if (chosen && chosen.layout.id !== s.layout.id && refineConstraints.length && !confirm('Switch layouts? Your refinements of the current layout will be discarded.')) return;
    if (!chosen || chosen.layout.id !== s.layout.id) setRefineConstraints([]);
    setChosen(s);
    setStage('refine');
    setTool('reorder');
  };
  const onRefineGesture = (g: EditGesture) => {
    if (!refinedLayout) return;
    const cons = gestureToConstraints(g, refinedLayout);
    if (!cons.length) return say('That gesture did not change any constraint.');
    setRefineConstraints((prev) => mergeConstraints(prev, cons));
  };
  const onLineClick = (c: string, t: number) => {
    if (tool === 'line-style') setSelectedChar(c);
    else if (tool === 'relationship') {
      if (!pendingRel) setPendingRel({ a: c, t });
      else {
        if (c !== pendingRel.a) {
          const t0 = Math.min(t, pendingRel.t);
          const t1 = Math.max(t, pendingRel.t);
          setStyle((s) => ({ ...s, relationships: [...s.relationships, { id: uid(), kind: place.relKind, a: pendingRel.a, b: c, t0, t1, color: '#8e44ad' }] }));
        }
        setPendingRel(null);
      }
    }
  };
  const onCanvasClick = (p: Point) => {
    if (tool === 'icon') setStyle((s) => ({ ...s, icons: [...s.icons, { id: uid(), x: p.x, y: p.y, icon: place.icon, size: place.iconSize }] }));
    else if (tool === 'text' && place.text.trim())
      setStyle((s) => ({ ...s, texts: [...s.texts, { id: uid(), x: p.x, y: p.y, text: place.text, size: place.textSize, color: place.textColor }] }));
    else if (tool === 'image' && place.image) {
      const img = new Image();
      img.onload = () => {
        const w = 80;
        const h = Math.round((80 * img.height) / Math.max(1, img.width));
        setStyle((s) => ({ ...s, images: [...s.images, { id: uid(), x: p.x - w / 2, y: p.y - h / 2, w, h, href: place.image! }] }));
      };
      img.src = place.image;
    }
  };
  const onMarkMove = (id: string, p: Point) =>
    setStyle((s) => ({
      ...s,
      icons: s.icons.map((m) => (m.id === id ? { ...m, ...p } : m)),
      texts: s.texts.map((m) => (m.id === id ? { ...m, ...p } : m)),
      images: s.images.map((m) => (m.id === id ? { ...m, ...p } : m)),
    }));
  const deleteMark = () => {
    if (!selectedMark) return;
    setStyle((s) => ({
      ...s,
      icons: s.icons.filter((m) => m.id !== selectedMark),
      texts: s.texts.filter((m) => m.id !== selectedMark),
      images: s.images.filter((m) => m.id !== selectedMark),
    }));
    setSelectedMark(null);
  };
  const svgString = () => {
    const svg = svgRef.current;
    if (!svg) return '';
    const clone = svg.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    const vb = svg.viewBox.baseVal;
    clone.setAttribute('width', String(Math.round(vb.width * 2)));
    clone.setAttribute('height', String(Math.round(vb.height * 2)));
    return new XMLSerializer().serializeToString(clone);
  };
  const exportSvg = () => download(`${script.title}.svg`, svgString(), 'image/svg+xml');
  const exportPng = () => {
    const s = svgString();
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = style.background;
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0);
      c.toBlob((b) => b && download(`${script.title}.png`, b));
    };
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(s)}`;
  };
  const exportProject = () =>
    download(`${script.title}.storyline.json`, JSON.stringify({ scriptSource, userConstraints, userReshapes, suggestions, chosenId: chosen?.layout.id ?? null, refineConstraints, style }, null, 2), 'application/json');
  const importProject = async (f: File) => {
    try {
      const p = JSON.parse(await f.text());
      loadScript(p.scriptSource);
      setUserConstraints(p.userConstraints ?? []);
      setUserReshapes(p.userReshapes ?? []);
      setSuggestions(p.suggestions ?? []);
      const ch = (p.suggestions ?? []).find((s: Suggestion) => s.layout.id === p.chosenId) ?? null;
      setChosen(ch);
      setRefineConstraints(p.refineConstraints ?? []);
      setStyleState(p.style ?? emptyStyle());
      if (ch) setStage('refine');
    } catch (e) {
      say(`Could not load project: ${(e as Error).message}`);
    }
  };

  // ---------- rendering ----------
  const geometryTools: { t: Tool; label: string; hint: string }[] = [
    { t: 'reorder', label: '⇅ Reorder', hint: 'Drag a line up or down past other lines to change their order.' },
    { t: 'bend', label: '↝ Bend', hint: 'Drag a point on a line to pull it (and its scene) to a new height.' },
    { t: 'straighten', label: '― Straighten', hint: 'Drag horizontally along a line to straighten that span (click to straighten all).' },
    { t: 'space', label: '↕ Space', hint: 'Press in the gap between groups and drag to widen or narrow it.' },
  ];
  const toolbar = (extra: { t: Tool; label: string; hint: string }[] = []) => (
    <div className="toolbar">
      {[...geometryTools, ...extra].map((x) => (
        <button key={x.t} className={tool === x.t ? 'active' : ''} onClick={() => setTool(x.t)} title={x.hint}>{x.label}</button>
      ))}
    </div>
  );
  const currentHint = [...geometryTools,
    { t: 'region' as Tool, hint: 'Drag a rectangle around the lines you want to reshape.' },
    { t: 'sketch' as Tool, hint: 'Draw the path the selected lines should follow.' }].find((x) => x.t === tool)?.hint;

  const constraintList = (list: LayoutConstraint[], set: (f: (l: LayoutConstraint[]) => LayoutConstraint[]) => void, title: string) => (
    <div className="panel">
      <h3>{title} <span className="count">{list.length}</span></h3>
      {list.length === 0 && <p className="hint">No constraints yet. Use the tools on the canvas.</p>}
      {list.map((c, i) => (
        <div key={i} className="listitem">
          <span>{describeConstraint(c, nameOf)}</span>
          <button onClick={() => set((l) => l.filter((_, j) => j !== i))} title="Remove">✕</button>
        </div>
      ))}
      {list.length > 0 && <button onClick={() => set(() => [])}>Clear all</button>}
    </div>
  );
  const metrics = (l: Layout) => (
    <span className="metrics">crossings {l.metrics.crossings} · wiggles {l.metrics.wiggles} · height {l.metrics.height}</span>
  );

  return (
    <div className="app">
      <header>
        <div className="brand">〰 Storyline Studio</div>
        <nav>
          <button className={stage === 'shape' ? 'active' : ''} onClick={() => { setStage('shape'); setTool('reorder'); }}>1 · Shape</button>
          <button className={stage === 'suggest' ? 'active' : ''} onClick={() => setStage('suggest')}>2 · AI suggestions {suggestions.length ? `(${suggestions.length})` : ''}</button>
          <button className={stage === 'refine' ? 'active' : ''} disabled={!chosen} onClick={() => { setStage('refine'); setTool('reorder'); }}>3 · Refine &amp; style</button>
        </nav>
        <div className="file">
          <select value="" onChange={(e) => e.target.value && loadScript(SAMPLES[Number(e.target.value)].source)}>
            <option value="">Load sample…</option>
            {SAMPLES.map((s, i) => <option key={i} value={i}>{s.name}</option>)}
          </select>
          <label className="filebtn">Open script<input type="file" accept=".json,.txt,.story" onChange={async (e) => { const f = e.target.files?.[0]; if (f) loadScript(await f.text()); e.target.value = ''; }} /></label>
          <button onClick={() => setEditingScript(true)}>Edit script</button>
          <button onClick={exportProject}>Save project</button>
          <label className="filebtn">Open project<input type="file" accept=".json" onChange={(e) => { const f = e.target.files?.[0]; if (f) importProject(f); e.target.value = ''; }} /></label>
        </div>
      </header>
      {scriptError && <div className="error banner">{scriptError}</div>}
      {flash && <div className="flash">{flash}</div>}

      <main>
        {stage === 'shape' && (
          <>
            <aside className="left">
              <div className="panel">
                <h3>{script.title}</h3>
                <p className="hint">{script.characters.length} characters · {script.scenes.length} scenes · {initialLayout.T} time steps</p>
              </div>
              <div className="panel">
                <h3>Constraint tools</h3>
                {toolbar()}
              </div>
              <div className="panel">
                <h3>Sketch reshape</h3>
                <div className="toolbar">
                  <button className={tool === 'region' ? 'active' : ''} onClick={() => setTool('region')}>▭ Select region</button>
                  <button className={tool === 'sketch' ? 'active' : ''} disabled={!region} onClick={() => setTool('sketch')}>✎ Sketch path</button>
                </div>
                <p className="hint">
                  {!region ? 'Select a region of lines first.' : `${regionChars.length} line(s) selected: ${regionChars.map(nameOf).join(', ') || '—'}.`}
                  {region && !sketchedPath && ' Now sketch the path they should follow.'}
                </p>
                <div className="row">
                  <button className="primary" disabled={!region || !sketchedPath || !regionChars.length} onClick={applyReshape}>Apply reshape</button>
                  <button disabled={!region && !sketchedPath} onClick={() => { setRegion(null); setSketchedPath(null); }}>Discard</button>
                </div>
                {userReshapes.map((r, i) => (
                  <div key={i} className="listitem">
                    <span>Reshape {i + 1}: {r.characters.map(nameOf).join(', ')}</span>
                    <button onClick={() => setUserReshapes((l) => l.filter((_, j) => j !== i))}>✕</button>
                  </div>
                ))}
              </div>
            </aside>
            <section className="center">
              <div className="canvas-head">
                <b>Your layout</b> <span className="tag">{userReshapes.length ? 'user_layout_2' : 'user_layout_1'}</span> {metrics(userLayout)}
                <span className="hint">{currentHint}</span>
              </div>
              <div className="canvas">
                <StorylineView
                  layout={userLayout} script={script} tool={tool} interactive
                  region={region} path={sketchedPath} highlight={regionChars}
                  onGesture={onEditGesture}
                  onRegion={(r) => { setRegion(r); setSketchedPath(null); setTool('sketch'); }}
                  onPath={(p) => setSketchedPath(p)}
                />
              </div>
              <div className="next-row">
                <button className="primary" onClick={() => setStage('suggest')}>Next: ask the AI for alternatives →</button>
              </div>
            </section>
            <aside className="right">
              <div className="panel">
                <h3>Initial layout (optimizer)</h3>
                <div className="thumb"><StorylineView layout={initialLayout} script={script} compact /></div>
                {metrics(initialLayout)}
              </div>
              {constraintList(userConstraints, setUserConstraints, 'Layout constraints')}
            </aside>
          </>
        )}

        {stage === 'suggest' && (
          <>
            <aside className="left">
              <AgentPanel
                running={agentRunning} limit={actionLimit} setLimit={setActionLimit}
                onTrigger={runAgent} onStop={() => abortRef.current?.abort()}
                progress={suggestions.length} error={agentError}
                disabledReason={userConstraints.length === 0 && userReshapes.length === 0 ? 'Edit the layout first so the agent has a design to follow.' : null}
              />
            </aside>
            <section className="center">
              <div className="compare">
                <div>
                  <div className="canvas-head"><b>Original optimized layout</b> {metrics(initialLayout)}</div>
                  <div className="canvas small"><StorylineView layout={initialLayout} script={script} /></div>
                </div>
                <div>
                  <div className="canvas-head"><b>Your layout</b> {metrics(userLayout)}</div>
                  <div className="canvas small"><StorylineView layout={userLayout} script={script} /></div>
                </div>
              </div>
              <div className="canvas-head"><b>Suggested layouts</b> <span className="hint">Click one to continue editing it.</span></div>
              <SuggestionGallery script={script} suggestions={suggestions} userLayout={userLayout} chosenId={chosen?.layout.id ?? null}
                running={agentRunning} limit={actionLimit} onChoose={choose} />
            </section>
          </>
        )}

        {stage === 'refine' && chosen && refinedLayout && (
          <>
            <aside className="left">
              <div className="panel">
                <h3>Refine geometry</h3>
                {toolbar()}
                <p className="hint">{geometryTools.find((g) => g.t === tool)?.hint}</p>
              </div>
              {constraintList(refineConstraints, setRefineConstraints, 'Refinement constraints')}
              <div className="panel">
                <h3>Chosen layout</h3>
                <p className="hint">Suggestion #{chosen.step}: {describeConstraint(chosen.action, nameOf)}</p>
                <button onClick={() => setStage('suggest')}>← Pick another suggestion</button>
              </div>
            </aside>
            <section className="center">
              <div className="canvas-head">
                <b>{refineConstraints.length ? 'Refined layout' : 'Chosen layout'}</b> {metrics(refinedLayout)}
              </div>
              <div className="canvas">
                <StorylineView
                  svgRef={svgRef}
                  layout={refinedLayout} script={script} style={style} tool={tool} interactive
                  selectedCharacter={tool === 'line-style' ? selectedChar : pendingRel?.a ?? null}
                  selectedMark={selectedMark}
                  onGesture={onRefineGesture}
                  onLineClick={onLineClick}
                  onCanvasClick={onCanvasClick}
                  onMarkMove={onMarkMove}
                  onMarkSelect={setSelectedMark}
                />
              </div>
            </section>
            <aside className="right">
              <StylePanel
                script={script} style={style} setStyle={setStyle} tool={tool} setTool={(t) => { setTool(t); setPendingRel(null); }}
                selectedChar={selectedChar} pendingRel={pendingRel} place={place} setPlace={setPlace}
                selectedMark={selectedMark} onDeleteMark={deleteMark} onExportSvg={exportSvg} onExportPng={exportPng}
              />
            </aside>
          </>
        )}
      </main>

      {editingScript && (
        <div className="modal" onClick={() => setEditingScript(false)}>
          <div className="modal-body" onClick={(e) => e.stopPropagation()}>
            <h3>Story script</h3>
            <p className="hint">JSON (<code>{'{title, characters, scenes:[{time, location, characters}]}'}</code>) or text lines <code>time | location | Name, Name</code>. Loading resets the layout.</p>
            <ScriptEditor initial={scriptSource} onLoad={loadScript} error={scriptError} onCancel={() => setEditingScript(false)} />
          </div>
        </div>
      )}
    </div>
  );
}

function ScriptEditor({ initial, onLoad, onCancel, error }: { initial: string; onLoad: (s: string) => void; onCancel: () => void; error: string | null }) {
  const [text, setText] = useState(initial);
  return (
    <>
      <textarea value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} />
      {error && <p className="error">{error}</p>}
      <div className="row">
        <button className="primary" onClick={() => onLoad(text)}>Load script</button>
        <button onClick={onCancel}>Cancel</button>
      </div>
    </>
  );
}
