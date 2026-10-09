// Shared application state: camera_feed, virtual_scene, proxy_library (shared by processes 1–3)
// and the custom libraries produced by process 4.
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { CameraFeed, PlacedProxy, Placement, ProxyAsset, VirtualScene } from '../shared/types.ts';
import { DEFAULT_PROXY_LIBRARY } from './assets/library.ts';
import type { CustomLibrary } from './tools/compose.ts';

const LS_SCENE = 'systemx.virtual_scene';
const LS_LIBS = 'systemx.custom_libraries';
const LS_ACTIVE = 'systemx.active_library';

function load<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function useAppState() {
  const [cameraFeed, setCameraFeed] = useState<CameraFeed | null>(null);
  const [virtualScene, setVirtualScene] = useState<VirtualScene>(() => load(LS_SCENE, { placements: [], version: 1 }));
  const [sceneHistory, setSceneHistory] = useState<VirtualScene[]>([]);
  const [customLibraries, setCustomLibraries] = useState<CustomLibrary[]>(() => load(LS_LIBS, []));
  const [activeLibraryId, setActiveLibraryId] = useState<string>(() => load(LS_ACTIVE, 'default'));

  useEffect(() => localStorage.setItem(LS_SCENE, JSON.stringify(virtualScene)), [virtualScene]);
  useEffect(() => localStorage.setItem(LS_LIBS, JSON.stringify(customLibraries)), [customLibraries]);
  useEffect(() => localStorage.setItem(LS_ACTIVE, JSON.stringify(activeLibraryId)), [activeLibraryId]);

  /** proxy_library: the active library */
  const proxyLibrary: ProxyAsset[] = useMemo(
    () => customLibraries.find((l) => l.id === activeLibraryId)?.assets ?? DEFAULT_PROXY_LIBRARY,
    [customLibraries, activeLibraryId],
  );

  /** Every asset ever available, so scenes keep rendering after switching library. */
  const allAssets: ProxyAsset[] = useMemo(
    () => [...DEFAULT_PROXY_LIBRARY, ...customLibraries.flatMap((l) => l.assets)],
    [customLibraries],
  );

  /** P1/P2 [tool_3 modify]: selected_proxy + placement -> virtual_scene (next version). */
  const addPlacement = useCallback(
    (assetId: string, placement: Placement) => {
      const p: PlacedProxy = { ...placement, assetId, uid: `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}` };
      setSceneHistory((h) => [...h, virtualScene].slice(-50));
      setVirtualScene({ placements: [...virtualScene.placements, p], version: virtualScene.version + 1 });
    },
    [virtualScene],
  );

  const undoScene = useCallback(() => {
    if (!sceneHistory.length) return;
    setVirtualScene(sceneHistory[sceneHistory.length - 1]);
    setSceneHistory(sceneHistory.slice(0, -1));
  }, [sceneHistory]);

  const clearScene = useCallback(() => {
    setSceneHistory((h) => [...h, virtualScene].slice(-50));
    setVirtualScene({ placements: [], version: virtualScene.version + 1 });
  }, [virtualScene]);

  const saveCustomLibrary = useCallback((lib: CustomLibrary) => setCustomLibraries((ls) => [lib, ...ls]), []);
  const deleteCustomLibrary = useCallback((id: string) => {
    setCustomLibraries((ls) => ls.filter((l) => l.id !== id));
    setActiveLibraryId((a) => (a === id ? 'default' : a));
  }, []);

  return {
    cameraFeed, setCameraFeed,
    virtualScene, addPlacement, undoScene, clearScene, canUndo: sceneHistory.length > 0,
    proxyLibrary, allAssets,
    customLibraries, saveCustomLibrary, deleteCustomLibrary,
    activeLibraryId, setActiveLibraryId,
  };
}

export type AppState = ReturnType<typeof useAppState>;
