// The 3D scene (scene: artifact spatial) and the processes that start from it: P3, P4, P5, P16, P18, P19.
import { useEffect, useRef, useState } from 'react';
import * as ops from '../ops';
import { currentScene, redoScene, setState, undoScene, useStore } from '../state/store';
import type { CameraView, Pt } from '../state/types';
import { SceneViewer } from '../three/viewer';
import { DrawLayer, type DrawStroke } from './DrawLayer';
import { ActionButton, run, Svg, Tag, toast } from './ui';

export let activeViewer: SceneViewer | null = null;

type Tab = 'canvas' | 'view' | 'overlay' | 'semantic' | 'sky' | 'tour' | 'history';
type DrawMode = 'none' | 'overlay' | 'semantic';

const LABELS: { label: string; color: string }[] = [
  { label: 'sky', color: '#7fb7f0' }, { label: 'cloud', color: '#d9e2ec' }, { label: 'mountain', color: '#7d6b8f' },
  { label: 'tree', color: '#2e8b57' }, { label: 'grass', color: '#8bc34a' }, { label: 'water', color: '#2b6cb0' },
  { label: 'building', color: '#b5651d' }, { label: 'road', color: '#555b66' }, { label: 'rock', color: '#9e9e9e' },
  { label: 'sand', color: '#e8cf8f' }, { label: 'person', color: '#e0452f' }, { label: 'flowers', color: '#e57bc2' },
];

export function ScenePanel() {
  const host = useRef<HTMLDivElement>(null);
  const viewer = useRef<SceneViewer | null>(null);
  const scene = useStore((s) => currentScene(s));
  const selectedCanvasId = useStore((s) => s.selectedCanvasId);
  const pickMode = useStore((s) => s.pickMode);
  const scenePoint = useStore((s) => s.scenePoint);
  const sceneIndex = useStore((s) => s.sceneIndex);
  const historyLen = useStore((s) => s.sceneHistory.length);
  const [gizmo, setGizmo] = useState<'off' | 'translate' | 'rotate'>('translate');
  const [tab, setTab] = useState<Tab>('canvas');
  const [drawMode, setDrawMode] = useState<DrawMode>('none');
  const [drawStrokes, setDrawStrokes] = useState<(DrawStroke & { label?: string })[]>([]);
  const [semLabel, setSemLabel] = useState(LABELS[0]);
  const [brush, setBrush] = useState(40);
  const [overlayColor, setOverlayColor] = useState('#1d1f24');

  useEffect(() => {
    const v = new SceneViewer(host.current!, {
      onSelectCanvas: (id) => setState(() => ({ selectedCanvasId: id })),
      onPickPoint: (p) => setState(() => ({ scenePoint: p, pickMode: false })),
      onCanvasTransform: (id, position, rotation) => ops.updateCanvas(id, { position, rotation }),
    });
    viewer.current = v;
    activeViewer = v;
    return () => { v.dispose(); activeViewer = null; };
  }, []);

  useEffect(() => {
    viewer.current?.setData(scene, selectedCanvasId, gizmo !== 'off' && drawMode === 'none', gizmo === 'rotate' ? 'rotate' : 'translate');
  }, [scene, selectedCanvasId, gizmo, drawMode]);

  useEffect(() => { if (viewer.current) viewer.current.mode = pickMode ? 'pick-point' : 'orbit'; }, [pickMode]);
  useEffect(() => { viewer.current?.setMarker(scenePoint?.point ?? null); }, [scenePoint]);
  useEffect(() => { if (viewer.current) viewer.current.controls.enabled = drawMode === 'none'; }, [drawMode]);

  const frameView = (name = 'view'): CameraView => viewer.current!.getFrameView(name);
  const selected = scene.canvases.find((c) => c.id === selectedCanvasId);

  const startDraw = (m: DrawMode) => { setDrawStrokes([]); setDrawMode(m); setTab(m === 'overlay' ? 'overlay' : 'semantic'); };

  return (
    <section className="panel scene-panel">
      <header className="panel-head">
        <h2>3D scene <Tag>scene_{sceneIndex + 1}</Tag></h2>
        <div className="row small">
          <button onClick={undoScene} disabled={sceneIndex === 0} title="earlier scene version">↶ Undo</button>
          <button onClick={redoScene} disabled={sceneIndex >= historyLen - 1}>↷ Redo</button>
        </div>
      </header>
      <div className="toolbar">
        <button className="primary" onClick={() => ops.addCanvas(frameView())} title="P1 [human generate] -> scene_2">＋ Canvas</button>
        <div className="seg">
          {(['translate', 'rotate', 'off'] as const).map((g) => (
            <button key={g} className={gizmo === g ? 'on' : ''} onClick={() => setGizmo(g)}>{g === 'translate' ? '✥ Move' : g === 'rotate' ? '⟳ Rotate' : 'No gizmo'}</button>
          ))}
        </div>
        {selected && (
          <>
            <label className="inline">size
              <input type="range" min={0.5} max={10} step={0.1} value={selected.size}
                onChange={(e) => ops.updateCanvas(selected.id, { size: Number(e.target.value) }, 'resize canvas')} />
            </label>
            <button onClick={() => ops.deleteCanvas(selected.id)}>Delete {selected.name}</button>
          </>
        )}
        <span className="spacer" />
        <div className="seg">
          <button className={drawMode === 'overlay' ? 'on' : ''} onClick={() => (drawMode === 'overlay' ? setDrawMode('none') : startDraw('overlay'))} title="P5 draw over the view">✎ Overlay sketch</button>
          <button className={drawMode === 'semantic' ? 'on' : ''} onClick={() => (drawMode === 'semantic' ? setDrawMode('none') : startDraw('semantic'))} title="P16 paint a semantic map">▦ Semantic map</button>
        </div>
      </div>

      <div className="viewport" ref={host}>
        <div className="frame" />
        {drawMode !== 'none' && (
          <div className="frame-draw">
            <DrawLayer
              className="overlay-canvas"
              strokes={drawStrokes}
              mode="draw"
              color={drawMode === 'semantic' ? semLabel.color : overlayColor}
              width={drawMode === 'semantic' ? brush : 5}
              alpha={drawMode === 'semantic' ? 0.6 : 1}
              background={drawMode === 'semantic' ? 'rgba(255,255,255,0.15)' : undefined}
              onStroke={(points) => setDrawStrokes((s) => [...s, {
                id: String(s.length), points,
                color: drawMode === 'semantic' ? semLabel.color : overlayColor,
                width: drawMode === 'semantic' ? brush : 5,
                label: drawMode === 'semantic' ? semLabel.label : undefined,
              }])}
            />
          </div>
        )}
        {pickMode && (
          <div className="banner">Click a point in the scene to set the target <Tag>image_target / segment_target</Tag>
            <button onClick={() => setState(() => ({ pickMode: false }))}>Cancel</button></div>
        )}
        {drawMode !== 'none' && <div className="banner">{drawMode === 'overlay' ? 'Draw over the view (camera locked). Finish in the Overlay tab.' : `Painting "${semLabel.label}". Finish in the Semantic tab.`}</div>}
      </div>

      <nav className="tabs">
        {([
          ['canvas', 'Canvas → image', 'P3'], ['view', 'View → image', 'P4'], ['overlay', 'Overlay', 'P5'], ['semantic', 'Semantic', 'P16'],
          ['sky', 'Sky', 'P18'], ['tour', 'Tour', 'P19'], ['history', 'History', ''],
        ] as const).map(([k, l, p]) => (
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l} <span className="muted">{p}</span></button>
        ))}
      </nav>
      <div className="tab-body">
        {tab === 'canvas' && <CanvasToImage />}
        {tab === 'view' && <ViewToImage frameView={frameView} />}
        {tab === 'overlay' && (
          <OverlayFlow active={drawMode === 'overlay'} strokes={drawStrokes} color={overlayColor} setColor={setOverlayColor}
            start={() => startDraw('overlay')} clear={() => setDrawStrokes([])}
            finish={() => {
              const view = frameView('overlay view');
              const res = ops.commitOverlay(view, drawStrokes.map((s) => ({ points: s.points as [number, number][], color: s.color, width: s.width })));
              setDrawMode('none'); setDrawStrokes([]);
              return { ...res, view };
            }} />
        )}
        {tab === 'semantic' && (
          <div className="flow">
            <p className="hint">P16: paint labelled regions over the current view <Tag>semantic_map</Tag>, then generate <Tag>semantic_image</Tag> with model_6.</p>
            {drawMode !== 'semantic' && <button onClick={() => startDraw('semantic')}>Start painting</button>}
            <div className="labels">
              {LABELS.map((l) => (
                <button key={l.label} className={`label-chip ${semLabel.label === l.label ? 'on' : ''}`} onClick={() => setSemLabel(l)}>
                  <i style={{ background: l.color }} />{l.label}
                </button>
              ))}
              <button className="label-chip" onClick={() => {
                const name = prompt('Label name');
                if (name) setSemLabel({ label: name.trim().toLowerCase(), color: `hsl(${Math.floor(Math.random() * 360)} 60% 55%)` });
              }}>＋ custom</button>
            </div>
            <label className="inline">brush <input type="range" min={8} max={120} value={brush} onChange={(e) => setBrush(Number(e.target.value))} /></label>
            <div className="row">
              <button onClick={() => setDrawStrokes((s) => s.slice(0, -1))} disabled={!drawStrokes.length}>Undo</button>
              <button onClick={() => setDrawStrokes([])} disabled={!drawStrokes.length}>Clear</button>
              <ActionButton className="primary" disabled={!drawStrokes.length} onClick={async () => {
                const regions = drawStrokes.map((s) => ({ label: s.label!, color: s.color, width: s.width, points: s.points as Pt[] }));
                const view = frameView('semantic view');
                setDrawMode('none');
                await ops.generateFromSemantic(regions, view);
                toast('Semantic image added to the image studio');
              }}>Generate image (model_6)</ActionButton>
            </div>
          </div>
        )}
        {tab === 'sky' && <SkyFlow hasSky={!!scene.sky} />}
        {tab === 'tour' && <TourFlow viewer={viewer} />}
        {tab === 'history' && <History />}
      </div>
    </section>
  );
}

function CanvasToImage() {
  const scene = useStore((s) => currentScene(s));
  const selectedCanvasId = useStore((s) => s.selectedCanvasId);
  const [render, setRender] = useState<{ canvasId: string; svg: string } | null>(null);
  const [prompt, setPrompt] = useState('');
  const canvas = scene.canvases.find((c) => c.id === selectedCanvasId);
  return (
    <div className="flow">
      <p className="hint">P3: select a canvas <Tag>canvas_selection</Tag> (click it in 3D), render its strokes <Tag>canvas_render</Tag>, describe it <Tag>canvas_prompt</Tag>, and model_2 turns it into <Tag>sketch_image</Tag>. Then use “Lift into 3D” (P7) on that image.</p>
      <div className="row">
        <button disabled={!canvas} onClick={() => run(() => setRender({ canvasId: canvas!.id, svg: ops.renderCanvas(canvas!.id) }))}>
          Render {canvas ? canvas.name : 'selected canvas'}
        </button>
      </div>
      {render && (
        <div className="render-card">
          <Svg svg={render.svg} className="render" title="canvas_render" />
          <div className="grow">
            <textarea placeholder="What does the sketch show? e.g. a cottage with two pine trees" value={prompt} onChange={(e) => setPrompt(e.target.value)} />
            <ActionButton className="primary" disabled={!prompt.trim()} onClick={async () => {
              await ops.generateFromCanvas(render.canvasId, render.svg, prompt);
              toast('sketch_image added to the image studio');
            }}>Generate sketch image (model_2)</ActionButton>
          </div>
        </div>
      )}
    </div>
  );
}

function ViewToImage({ frameView }: { frameView: (n?: string) => CameraView }) {
  const [cap, setCap] = useState<{ view: CameraView; svg: string } | null>(null);
  const [prompt, setPrompt] = useState('');
  return (
    <div className="flow">
      <p className="hint">P4: frame the shot inside the dashed square, capture <Tag>camera_view</Tag>, check the render <Tag>view_render</Tag>, describe it <Tag>view_prompt</Tag>; model_2 produces <Tag>view_image</Tag>.</p>
      <button onClick={() => { const view = frameView('captured view'); setCap({ view, svg: ops.renderView(view) }); }}>Capture current view</button>
      {cap && (
        <div className="render-card">
          <Svg svg={cap.svg} className="render" title="view_render" />
          <div className="grow">
            <textarea placeholder="Describe the scene in this view, e.g. a misty forest clearing at dawn" value={prompt} onChange={(e) => setPrompt(e.target.value)} />
            <ActionButton className="primary" disabled={!prompt.trim()} onClick={async () => {
              await ops.generateFromView(cap.view, cap.svg, prompt);
              toast('view_image added to the image studio');
            }}>Generate view image (model_2)</ActionButton>
            <button onClick={() => activeViewer?.setCameraView(cap.view)}>Return to this view</button>
          </div>
        </div>
      )}
    </div>
  );
}

function OverlayFlow({ active, strokes, color, setColor, start, clear, finish }: {
  active: boolean; strokes: DrawStroke[]; color: string; setColor: (c: string) => void;
  start: () => void; clear: () => void; finish: () => { overlay: string; background: string; view: CameraView };
}) {
  const [res, setRes] = useState<{ overlay: string; background: string; view: CameraView } | null>(null);
  const [prompt, setPrompt] = useState('');
  return (
    <div className="flow">
      <p className="hint">P5: draw new content over the current view <Tag>overlay_sketch</Tag>; it is stored in the scene as a camera-facing overlay canvas (scene_4). The overlay and the background are rendered separately and model_2 combines them into <Tag>referenced_image</Tag>.</p>
      <div className="row">
        {!active && <button onClick={start}>Start overlay sketch</button>}
        {active && (
          <>
            {['#1d1f24', '#d0453a', '#2f6fed', '#2e9c5a'].map((c) => (
              <button key={c} className={`swatch ${c === color ? 'on' : ''}`} style={{ background: c }} onClick={() => setColor(c)} aria-label={c} />
            ))}
            <button onClick={clear} disabled={!strokes.length}>Clear</button>
            <button className="primary" disabled={!strokes.length} onClick={() => run(() => setRes(finish()))}>Finish overlay → render</button>
          </>
        )}
      </div>
      {res && (
        <div className="render-card">
          <div className="pair">
            <figure><Svg svg={res.overlay} className="render" /><figcaption>overlay_render</figcaption></figure>
            <figure><Svg svg={res.background} className="render" /><figcaption>background_render</figcaption></figure>
          </div>
          <div className="grow">
            <textarea placeholder="What did you add? e.g. a hot-air balloon above the house" value={prompt} onChange={(e) => setPrompt(e.target.value)} />
            <ActionButton className="primary" disabled={!prompt.trim()} onClick={async () => {
              await ops.generateFromOverlay(res.overlay, res.background, prompt, res.view);
              toast('referenced_image added to the image studio');
            }}>Generate referenced image (model_2)</ActionButton>
          </div>
        </div>
      )}
    </div>
  );
}

function SkyFlow({ hasSky }: { hasSky: boolean }) {
  const [prompt, setPrompt] = useState('');
  return (
    <div className="flow">
      <p className="hint">P18: describe a sky <Tag>sky_prompt</Tag>; model_9 generates <Tag>sky_texture</Tag> which is wrapped around the scene (scene_8). Undo restores the previous sky.</p>
      <div className="row">
        <input className="grow" placeholder="e.g. warm sunset with long pink clouds" value={prompt} onChange={(e) => setPrompt(e.target.value)} />
        <ActionButton className="primary" disabled={!prompt.trim()} onClick={() => ops.generateSky(prompt)}>Generate sky (model_9)</ActionButton>
        {hasSky && <button onClick={ops.removeSky}>Remove sky</button>}
      </div>
    </div>
  );
}

function TourFlow({ viewer }: { viewer: React.MutableRefObject<SceneViewer | null> }) {
  const bookmarks = useStore((s) => s.bookmarks);
  const [secs, setSecs] = useState(3);
  const [video, setVideo] = useState<string | null>(null);
  return (
    <div className="flow">
      <p className="hint">P19: bookmark camera shots <Tag>camera_bookmarks</Tag>; a smooth <Tag>camera_path</Tag> is built through them and played back while recording a video <Tag>tour</Tag>.</p>
      <div className="row">
        <button onClick={() => ops.addBookmark(viewer.current!.getCameraView())}>＋ Bookmark this view</button>
        <label className="inline">seconds per shot <input type="number" min={1} max={20} value={secs} onChange={(e) => setSecs(Number(e.target.value) || 3)} /></label>
        <ActionButton disabled={bookmarks.length < 2} onClick={() => ops.recordTour(viewer.current!, secs, false)}>▶ Preview</ActionButton>
        <ActionButton className="primary" disabled={bookmarks.length < 2} onClick={async () => {
          const blob = await ops.recordTour(viewer.current!, secs, true);
          if (blob) setVideo(URL.createObjectURL(blob));
          else toast('Recording is not supported in this browser', 'error');
        }}>● Record tour</ActionButton>
      </div>
      <ol className="bookmarks">
        {bookmarks.map((b, i) => (
          <li key={b.id}>
            <button className="link" onClick={() => viewer.current?.setCameraView(b)}>{b.name}</button>
            <button className="mini" disabled={i === 0} onClick={() => setState((s) => { const a = [...s.bookmarks]; [a[i - 1], a[i]] = [a[i], a[i - 1]]; return { bookmarks: a }; })}>↑</button>
            <button className="mini" onClick={() => setState((s) => ({ bookmarks: s.bookmarks.filter((x) => x.id !== b.id) }))}>✕</button>
          </li>
        ))}
      </ol>
      {video && (
        <div className="render-card">
          <video src={video} controls className="tour" />
          <a href={video} download="tour.webm">Download tour.webm</a>
        </div>
      )}
    </div>
  );
}

function History() {
  const hist = useStore((s) => s.sceneHistory);
  const idx = useStore((s) => s.sceneIndex);
  const scene = useStore((s) => currentScene(s));
  return (
    <div className="flow history">
      <ol>
        {hist.map((h, i) => (
          <li key={i} className={i === idx ? 'on' : i > idx ? 'future' : ''}>
            <button className="link" onClick={() => setState(() => ({ sceneIndex: i }))}>{h.label}</button> <span className="muted">{h.process}</span>
          </li>
        ))}
      </ol>
      {scene.billboards.length > 0 && (
        <>
          <h4>Placed images</h4>
          <ul className="placed">
            {scene.billboards.map((b) => (
              <li key={b.id}><Svg svg={b.svg} className="thumb-xs" /> {b.label} <span className="muted">{b.source}</span>
                <button className="mini" onClick={() => ops.deleteBillboard(b.id)}>✕</button></li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
