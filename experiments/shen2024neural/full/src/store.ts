import { createContext, useContext } from 'react';
import type { CameraSnapshot, CanvasPlane, EditorMode, GalleryImage, Job, PendingPick, Scene, StrokeRef } from './types';
import type { SceneEngine } from './engine/SceneEngine';

export interface AppApi {
  engine: SceneEngine | null;
  scene: Scene;
  updateScene(fn: (s: Scene) => Scene, label?: string): void;
  undo(): void;
  canUndo: boolean;
  gallery: GalleryImage[];
  addImages(imgs: GalleryImage[]): void;
  removeImage(id: string): void;
  jobs: Job[];
  runJob<T>(label: string, fn: () => Promise<T>): Promise<T | undefined>;
  mode: EditorMode;
  setMode(m: EditorMode): void;
  selectedStrokes: StrokeRef[];
  setSelectedStrokes(s: StrokeRef[]): void;
  selectedCanvas: string | null;
  setSelectedCanvas(id: string | null): void;
  pending: PendingPick | null;
  startPick(p: PendingPick): void;
  cancelPick(): void;
  openStudio(id: string | null): void;
  addCanvas(kind: 'front' | 'floor' | 'wall', opts?: { width?: number; height?: number; name?: string }): CanvasPlane;
  bookmarks: CameraSnapshot[];
  setBookmarks(b: CameraSnapshot[]): void;
  notify(msg: string): void;
}

export const AppCtx = createContext<AppApi>(null as any);
export const useApp = () => useContext(AppCtx);

/** Image kinds that the Image Studio operations (P8–P15, P17) take as input: the text_image family. */
export const STUDIO_KINDS = new Set(['text_image']);

/** In-memory regeneration recipes for generative (~) outputs: image id -> re-run the same step with the same inputs. */
export const regenerators = new Map<string, { label: string; run: () => Promise<import('./types').GalleryImage[]> }>();

/** Run a generative step as a job, register how to regenerate it, and add the results to the gallery for review. */
export async function generate(app: AppApi, label: string, run: () => Promise<import('./types').GalleryImage[]>) {
  const out = await app.runJob(label, run);
  if (!out?.length) return out;
  for (const img of out) regenerators.set(img.id, { label, run });
  app.addImages(out);
  return out;
}
