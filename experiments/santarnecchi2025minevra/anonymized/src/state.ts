import { useCallback, useEffect, useState } from 'react';
import type { Scene } from '../shared/types';

const KEY = 'system-x.scene.v1';

function load(): Scene {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '');
    if (s && Array.isArray(s.objects)) return s;
  } catch {
    /* ignore */
  }
  return { objects: [] };
}

/**
 * r4 / r9 / r14 — the scene, with version history.
 * Every commit (tool_3 compose or human modify) creates a new version; undo/redo walks the versions.
 */
export function useSceneHistory() {
  const [hist, setHist] = useState<{ past: Scene[]; present: Scene; future: Scene[] }>(() => ({
    past: [],
    present: load(),
    future: [],
  }));

  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(hist.present));
  }, [hist.present]);

  const commit = useCallback((next: Scene) => {
    setHist((h) => ({ past: [...h.past, h.present].slice(-100), present: next, future: [] }));
  }, []);
  const undo = useCallback(() => {
    setHist((h) => (h.past.length ? { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] } : h));
  }, []);
  const redo = useCallback(() => {
    setHist((h) => (h.future.length ? { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) } : h));
  }, []);

  return {
    scene: hist.present,
    commit,
    undo,
    redo,
    canUndo: hist.past.length > 0,
    canRedo: hist.future.length > 0,
  };
}
