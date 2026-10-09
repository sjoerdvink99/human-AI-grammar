// Application state shared across processes, persisted to localStorage.
import { useEffect, useState } from 'react';
import type { LayoutRegion, Rect, SceneObject, Visual } from '../shared/types.ts';

export type Mode = 'object' | 'scene' | 'layout' | 'arrange';
export type View = 'scene' | 'layout';

function usePersistent<T>(key: string, init: T): [T, (v: T | ((p: T) => T)) => void] {
  const [v, setV] = useState<T>(() => {
    try {
      const s = localStorage.getItem(key);
      return s ? (JSON.parse(s) as T) : init;
    } catch { return init; }
  });
  useEffect(() => { localStorage.setItem(key, JSON.stringify(v)); }, [key, v]);
  return [v, setV];
}

export function useAppState() {
  /** r1 / r11 / r16 / r33 / r36 — the scene (artifact spatial). */
  const [scene, setScene] = usePersistent<SceneObject[]>('sx.scene', []);
  /** Previous scene kept when a generation replaces it (r11 before r16 / r33). */
  const [prevScene, setPrevScene] = useState<SceneObject[] | null>(null);
  /** r9 — library of generated visuals. */
  const [library, setLibrary] = usePersistent<Visual[]>('sx.library', []);
  /** r21/r22 → r29/r30 — labelled layout. */
  const [layout, setLayout] = usePersistent<LayoutRegion[]>('sx.layout', []);
  const [mode, setMode] = useState<Mode>('object');
  const [view, setView] = useState<View>('scene');
  /** r38 (selection spatial)* on the scene. */
  const [selected, setSelected] = useState<string[]>([]);
  const [layoutSelected, setLayoutSelected] = useState<string[]>([]);
  /** r3 — region drawn on the scene. */
  const [region, setRegion] = useState<Rect | null>(null);
  /** r23 — region drawn on the layout. */
  const [layoutRegion, setLayoutRegion] = useState<Rect | null>(null);
  const [tool, setTool] = useState<'select' | 'region'>('region');
  const [busy, setBusy] = useState<string | null>(null);
  const [speakBack, setSpeakBack] = usePersistent<boolean>('sx.speakBack', true);

  return {
    scene, setScene, prevScene, setPrevScene, library, setLibrary, layout, setLayout, mode, setMode, view, setView,
    selected, setSelected, layoutSelected, setLayoutSelected, region, setRegion, layoutRegion, setLayoutRegion,
    tool, setTool, busy, setBusy, speakBack, setSpeakBack,
  };
}
export type AppState = ReturnType<typeof useAppState>;
