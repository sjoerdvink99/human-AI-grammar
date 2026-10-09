import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { SceneEngine } from './engine/SceneEngine';
import { AppCtx, type AppApi } from './store';
import type { CameraSnapshot, CanvasPlane, EditorMode, GalleryImage, Job, PendingPick, Scene, StrokeRef } from './types';
import { newId, svgToDataUrl } from './tools/svgTools';
import { projectStrokes } from './tools/projection';
import { projectImage, projectSegments } from './workflows';
import { SketchPanel } from './panels/SketchPanel';
import { GeneratePanel } from './panels/GeneratePanel';
import { EnvironmentPanel } from './panels/EnvironmentPanel';
import { TourPanel } from './panels/TourPanel';
import { Gallery } from './panels/Gallery';
import { ImageStudio } from './panels/ImageStudio';
import { JobList } from './panels/JobList';

const EMPTY: Scene = { version: 1, canvases: [], sky: null };
const TABS = ['Sketch', 'Generate', 'Environment', 'Tour'] as const;

export default function App() {
  const host = useRef<HTMLDivElement>(null);
  const [engine, setEngine] = useState<SceneEngine | null>(null);
  const [scene, setScene] = useState<Scene>(EMPTY);
  const [history, setHistory] = useState<Scene[]>([]);
  const [gallery, setGallery] = useState<GalleryImage[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [mode, setModeState] = useState<EditorMode>('navigate');
  const [selectedStrokes, setSelectedStrokes] = useState<StrokeRef[]>([]);
  const [selectedCanvas, setSelectedCanvas] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingPick | null>(null);
  const [prevMode, setPrevMode] = useState<EditorMode>('navigate');
  const [studioId, setStudioId] = useState<string | null>(null);
  const [bookmarks, setBookmarks] = useState<CameraSnapshot[]>([]);
  const [tab, setTab] = useState<(typeof TABS)[number]>('Sketch');
  const [toast, setToast] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const sceneRef = useRef(scene);
  sceneRef.current = scene;

  const notify = useCallback((m: string) => {
    setToast(m);
    setTimeout(() => setToast((t) => (t === m ? null : t)), 5000);
  }, []);

  const updateScene = useCallback((fn: (s: Scene) => Scene) => {
    const prev = sceneRef.current;
    const next = fn(prev);
    if (next === prev) return;
    setHistory((h) => [...h.slice(-29), prev]);
    const v = { ...next, version: prev.version + 1 };
    sceneRef.current = v;
    setScene(v);
  }, []);

  const undo = useCallback(() => {
    setHistory((h) => {
      if (!h.length) return h;
      const last = h[h.length - 1];
      sceneRef.current = last;
      setScene(last);
      return h.slice(0, -1);
    });
  }, []);

  const runJob = useCallback(async <T,>(label: string, fn: () => Promise<T>) => {
    const id = newId('job');
    setJobs((j) => [{ id, label, status: 'running', started: Date.now() } as Job, ...j].slice(0, 30));
    try {
      const r = await fn();
      setJobs((j) => j.map((x) => (x.id === id ? { ...x, status: 'done', ended: Date.now() } : x)));
      return r;
    } catch (e: any) {
      setJobs((j) => j.map((x) => (x.id === id ? { ...x, status: 'error', ended: Date.now(), error: String(e?.message ?? e) } : x)));
      notify(`${label} failed: ${e?.message ?? e}`);
      return undefined;
    }
  }, [notify]);

  const addImages = useCallback((imgs: GalleryImage[]) => {
    setGallery((g) => {
      const counts: Record<string, number> = {};
      for (const x of g) counts[x.kind] = Math.max(counts[x.kind] ?? 0, Number(x.label.split('_').pop()) || 0);
      const labelled = imgs.map((i) => ({ ...i, label: `${i.kind}_${(counts[i.kind] = (counts[i.kind] ?? 0) + 1)}` }));
      return [...labelled.reverse(), ...g];
    });
  }, []);

  const setMode = useCallback((m: EditorMode) => setModeState(m), []);

  // ---- engine lifecycle ----
  const handlers = useRef<any>({});
  useEffect(() => {
    const e = new SceneEngine(host.current!, {
      onStroke: (...a) => handlers.current.onStroke(...a),
      onStrokeClick: (...a) => handlers.current.onStrokeClick(...a),
      onCanvasClick: (...a) => handlers.current.onCanvasClick(...a),
      onTransformEnd: (...a) => handlers.current.onTransformEnd(...a),
    });
    setEngine(e);
    (window as any).__engine = e;
    return () => e.dispose();
  }, []);
  useEffect(() => engine?.setScene(scene), [engine, scene]);
  useEffect(() => engine?.setMode(mode), [engine, mode]);
  useEffect(() => engine?.setSelection(selectedStrokes, selectedCanvas), [engine, selectedStrokes, selectedCanvas]);

  // ---- persistence ----
  useEffect(() => {
    fetch('/api/project')
      .then((r) => r.json())
      .then((p) => {
        if (p?.scene) {
          sceneRef.current = p.scene;
          setScene(p.scene);
          setGallery(p.gallery ?? []);
          setBookmarks(p.bookmarks ?? []);
        }
      })
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, []);
  useEffect(() => {
    if (!loaded) return;
    const t = setTimeout(() => {
      fetch('/api/project', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ scene, gallery, bookmarks }) }).catch(() => {});
    }, 1500);
    return () => clearTimeout(t);
  }, [scene, gallery, bookmarks, loaded]);

  const addCanvas = useCallback(
    (kind: 'front' | 'floor' | 'wall', opts: { width?: number; height?: number; name?: string } = {}) => {
      let position: [number, number, number];
      let quaternion: [number, number, number, number];
      if (kind === 'front' && engine) ({ position, quaternion } = engine.poseInFront(4));
      else if (kind === 'floor') {
        position = [0, 0.001, 0];
        quaternion = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0)).toArray() as any;
      } else {
        position = [0, 2, -3 - sceneRef.current.canvases.length * 0.5];
        quaternion = [0, 0, 0, 1];
      }
      const c: CanvasPlane = {
        id: newId('canvas'),
        name: opts.name ?? `Canvas ${sceneRef.current.canvases.length + 1}`,
        position: position!,
        quaternion: quaternion!,
        width: opts.width ?? (kind === 'floor' ? 10 : 6),
        height: opts.height ?? (kind === 'floor' ? 8 : 4),
        strokes: [],
        paint: null,
      };
      updateScene((s) => ({ ...s, canvases: [...s.canvases, c] }));
      setSelectedCanvas(c.id);
      return c;
    },
    [engine, updateScene],
  );

  const startPick = useCallback(
    (p: PendingPick) => {
      setPrevMode(mode === 'pick' ? prevMode : mode);
      setPending(p);
      setModeState('pick');
    },
    [mode, prevMode],
  );
  const cancelPick = useCallback(() => {
    setPending(null);
    setModeState(prevMode);
  }, [prevMode]);

  // ---- viewport callbacks ----
  handlers.current = {
    onStroke(canvasId: string, stroke: any) {
      updateScene((s) => ({ ...s, canvases: s.canvases.map((c) => (c.id === canvasId ? { ...c, strokes: [...c.strokes, stroke] } : c)) }));
    },
    onStrokeClick(ref: StrokeRef | null, additive: boolean) {
      if (!ref) return !additive && setSelectedStrokes([]);
      setSelectedStrokes((cur) => {
        const has = cur.some((r) => r.strokeId === ref.strokeId);
        if (additive) return has ? cur.filter((r) => r.strokeId !== ref.strokeId) : [...cur, ref];
        return [ref];
      });
    },
    onTransformEnd(id: string, position: any, quaternion: any) {
      updateScene((s) => ({ ...s, canvases: s.canvases.map((c) => (c.id === id ? { ...c, position, quaternion } : c)) }));
    },
    onCanvasClick(id: string | null) {
      if (!pending) {
        setSelectedCanvas(id);
        return;
      }
      if (!id) return;
      const target = sceneRef.current.canvases.find((c) => c.id === id)!;
      const p = pending;
      setPending(null);
      setModeState(prevMode);
      if (p.kind === 'strokes') {
        if (p.strokes.every((r) => r.canvasId === id)) {
          notify('Those strokes are already on this canvas — pick a different plane.');
          setPending(p);
          setModeState('pick');
          return;
        }
        // P1 [tool translate]: project strokes onto target_canvas
        const cam = engine!.camera;
        updateScene((s) => {
          const moved = new Map<string, Set<string>>();
          for (const r of p.strokes) {
            if (r.canvasId === id) continue;
            if (!moved.has(r.canvasId)) moved.set(r.canvasId, new Set());
            moved.get(r.canvasId)!.add(r.strokeId);
          }
          const added: any[] = [];
          for (const [srcId, ids] of moved) {
            const src = s.canvases.find((c) => c.id === srcId)!;
            added.push(...projectStrokes(src.strokes.filter((st) => ids.has(st.id)), src, target, cam));
          }
          return {
            ...s,
            canvases: s.canvases.map((c) =>
              c.id === id ? { ...c, strokes: [...c.strokes, ...added] } : moved.has(c.id) ? { ...c, strokes: c.strokes.filter((st) => !moved.get(c.id)!.has(st.id)) } : c,
            ),
          };
        });
        setSelectedStrokes([]);
        notify(`Projected ${p.strokes.filter((r) => r.canvasId !== id).length} stroke(s) onto ${target.name}`);
      } else if (p.kind === 'image') {
        const img = gallery.find((g) => g.id === p.imageId)!;
        const cam = engine!.snapshot();
        runJob(`P6 project ${img.label} → ${target.name}`, async () => {
          const paint = await projectImage(img, target, cam);
          updateScene((s) => ({ ...s, canvases: s.canvases.map((c) => (c.id === id ? { ...c, paint } : c)) }));
        });
      } else if (p.kind === 'segments') {
        const img = gallery.find((g) => g.id === p.imageId)!;
        const cam = engine!.snapshot();
        runJob(`P8 project marked object of ${img.label} → ${target.name}`, async () => {
          const r = await projectSegments(img, p.region, target, cam);
          updateScene((s) => ({ ...s, canvases: s.canvases.map((c) => (c.id === id ? { ...c, paint: r.paint } : c)) }));
          notify(`Projected segments: ${r.labels.join(', ')}`);
        });
      }
    },
  };

  // ---- keyboard ----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input,textarea,select')) return;
      if (e.key === 'Escape' && pending) cancelPick();
      if ((e.metaKey || e.ctrlKey) && e.key === 'z') {
        e.preventDefault();
        undo();
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedStrokes.length) {
        const ids = new Set(selectedStrokes.map((s) => s.strokeId));
        updateScene((s) => ({ ...s, canvases: s.canvases.map((c) => ({ ...c, strokes: c.strokes.filter((st) => !ids.has(st.id)) })) }));
        setSelectedStrokes([]);
      }
      if (e.key === 'w') engine?.setGizmoMode('translate');
      if (e.key === 'e') engine?.setGizmoMode('rotate');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pending, cancelPick, undo, selectedStrokes, engine, updateScene]);

  const api: AppApi = {
    engine,
    scene,
    updateScene,
    undo,
    canUndo: history.length > 0,
    gallery,
    addImages,
    removeImage: (id) => setGallery((g) => g.filter((x) => x.id !== id)),
    jobs,
    runJob,
    mode,
    setMode,
    selectedStrokes,
    setSelectedStrokes,
    selectedCanvas,
    setSelectedCanvas,
    pending,
    startPick,
    cancelPick,
    openStudio: setStudioId,
    addCanvas,
    bookmarks,
    setBookmarks,
    notify,
  };

  const pickImage = pending && pending.kind !== 'strokes' ? gallery.find((g) => g.id === pending.imageId) : null;
  const showOverlay = pickImage && (!pickImage.camera || pickImage.camera.type === 'perspective');
  const studioImg = useMemo(() => gallery.find((g) => g.id === studioId) ?? null, [gallery, studioId]);

  return (
    <AppCtx.Provider value={api}>
      <div className="app">
        <header className="topbar">
          <div className="brand">System X · Scenic Sketch Studio</div>
          <div className="modes">
            {(['navigate', 'draw', 'select', 'transform'] as EditorMode[]).map((m) => (
              <button key={m} className={mode === m ? 'on' : ''} onClick={() => (pending ? cancelPick() : null, setModeState(m))} title={MODE_HINT[m]}>
                {MODE_LABEL[m]}
              </button>
            ))}
            <span className="sep" />
            <button disabled={!history.length} onClick={undo} title="Undo scene change (Ctrl/Cmd+Z)">
              ↶ Undo
            </button>
          </div>
          <div className="scene-version">scene v{scene.version} · {scene.canvases.length} canvases</div>
        </header>
        <aside className="left">
          <nav className="tabs">
            {TABS.map((t) => (
              <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>
                {t}
              </button>
            ))}
          </nav>
          <div className="panel-body">
            {tab === 'Sketch' && <SketchPanel />}
            {tab === 'Generate' && <GeneratePanel />}
            {tab === 'Environment' && <EnvironmentPanel />}
            {tab === 'Tour' && <TourPanel />}
          </div>
        </aside>
        <main className="viewport">
          <div ref={host} className="gl-host" />
          {showOverlay && (
            <div className="projector">
              <img src={svgToDataUrl(pickImage!.svg)} style={{ aspectRatio: `${pickImage!.width}/${pickImage!.height}` }} />
            </div>
          )}
          {pending && (
            <div className="pick-banner">
              {pending.kind === 'strokes' && `Click the destination plane for ${pending.strokes.length} stroke(s).`}
              {pending.kind === 'image' && 'Click the destination plane — the image is projected from this viewpoint.'}
              {pending.kind === 'segments' && 'Click the destination plane for the marked object.'}
              <button onClick={cancelPick}>Cancel (Esc)</button>
            </div>
          )}
          <div className="hint">{pending ? '' : MODE_HINT[mode]}</div>
          {toast && <div className="toast">{toast}</div>}
        </main>
        <aside className="right">
          <JobList />
          <Gallery />
        </aside>
        {studioImg && <ImageStudio img={studioImg} onClose={() => setStudioId(null)} />}
      </div>
    </AppCtx.Provider>
  );
}

const MODE_LABEL: Record<EditorMode, string> = { navigate: '🧭 Navigate', draw: '✏️ Draw', select: '⬚ Select strokes', transform: '✥ Move canvas', pick: 'Pick' };
const MODE_HINT: Record<EditorMode, string> = {
  navigate: 'Drag to orbit, right-drag to pan, scroll to zoom. Click a canvas to select it.',
  draw: 'Drag on a canvas to draw. Right-drag pans, scroll zooms.',
  select: 'Click strokes to select them (Shift = add). Delete removes them.',
  transform: 'Click a canvas, then drag the gizmo. W = move, E = rotate.',
  pick: '',
};
