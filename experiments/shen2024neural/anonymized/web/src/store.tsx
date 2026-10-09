// Application state, named after the design identifiers. Shared by all processes.
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Camera, ImageDoc, Rect, Scene, SpatialLabel, Stroke, Vec3 } from '../../shared/types';
import { DEFAULT_CAMERA, defaultScene, newId } from '../../shared/scene';

export type SceneMode = 'select' | 'frame' | 'sketch' | 'label';

export interface SceneVersion {
  id: string;
  rep: string; // r1_2 … r1_8
  note: string;
  scene: Scene;
  at: number;
}

function load<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(`scene-studio:${key}`);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}
function save(key: string, v: unknown) {
  try {
    localStorage.setItem(`scene-studio:${key}`, JSON.stringify(v));
  } catch {
    /* quota exceeded: keep working in memory */
  }
}

function useStudioState() {
  const [scene, setSceneRaw] = useState<Scene>(() => load('scene', defaultScene())); // r1
  const [camera, setCamera] = useState<Camera>(() => load('camera', DEFAULT_CAMERA)); // r2
  const [versions, setVersions] = useState<SceneVersion[]>(() => load('versions', [] as SceneVersion[]));
  const [selectedIds, setSelectedIds] = useState<string[]>([]); // r3
  const [dropPoint, setDropPoint] = useState<Vec3 | null>(null); // r4
  const [frame, setFrame] = useState<Rect | null>(null); // r7
  const [strokes, setStrokes] = useState<Stroke[]>([]); // r15
  const [labels, setLabels] = useState<SpatialLabel[]>([]); // r34
  const [pendingLabel, setPendingLabel] = useState('');
  const [mode, setMode] = useState<SceneMode>('select');
  const [images, setImages] = useState<ImageDoc[]>(() => load('images', [] as ImageDoc[])); // r6 versions
  const [currentImageId, setCurrentImageId] = useState<string | null>(() => load('currentImage', null));

  useEffect(() => save('scene', scene), [scene]);
  useEffect(() => save('camera', camera), [camera]);
  useEffect(() => save('versions', versions.slice(-30)), [versions]);
  useEffect(() => save('images', images.slice(-40)), [images]);
  useEffect(() => save('currentImage', currentImageId), [currentImageId]);

  // Latest scene, so async steps that finish later build on the current r1, not a stale copy.
  const sceneRef = useRef(scene);

  /** Commit a new version of r1 (keeps earlier versions for revert). Pass a function to update the latest scene. */
  function commitScene(nextOrFn: Scene | ((current: Scene) => Scene), rep: string, note: string) {
    const next = typeof nextOrFn === 'function' ? nextOrFn(sceneRef.current) : nextOrFn;
    sceneRef.current = next;
    setSceneRaw(next);
    setVersions((vs) => {
      const last = vs[vs.length - 1];
      // coalesce rapid manual edits into one version
      if (last && last.rep === rep && rep === 'r1_2' && Date.now() - last.at < 2000) {
        return [...vs.slice(0, -1), { ...last, scene: next, at: Date.now(), note }];
      }
      return [...vs, { id: newId('v'), rep, note, scene: next, at: Date.now() }].slice(-30);
    });
  }

  function addImage(svg: string, rep: string, note: string): ImageDoc {
    const doc: ImageDoc = { id: newId('img'), rep, svg, note, createdAt: Date.now() };
    setImages((xs) => [...xs, doc]);
    setCurrentImageId(doc.id);
    return doc;
  }

  const currentImage = images.find((i) => i.id === currentImageId) ?? images[images.length - 1] ?? null;

  return {
    scene, commitScene, camera, setCamera, versions,
    selectedIds, setSelectedIds, dropPoint, setDropPoint, frame, setFrame,
    strokes, setStrokes, labels, setLabels, pendingLabel, setPendingLabel, mode, setMode,
    images, setImages, addImage, currentImage, setCurrentImageId,
  };
}

export type Studio = ReturnType<typeof useStudioState>;
const Ctx = createContext<Studio | null>(null);

export function StudioProvider({ children }: { children: ReactNode }) {
  const s = useStudioState();
  return <Ctx.Provider value={s}>{children}</Ctx.Provider>;
}

export function useStudio(): Studio {
  const s = useContext(Ctx);
  if (!s) throw new Error('StudioProvider missing');
  return s;
}
