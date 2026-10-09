// Typed client for the model endpoints (one per model operation in the design).
import type { PromptDetails, Rect, SegmentPolygon, VideoLayout } from '../../shared/types';

async function post<T>(path: string, body: unknown): Promise<T> {
  const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({ ok: false, error: r.statusText }));
  if (!j.ok) throw new Error(j.error || 'request failed');
  return j.result as T;
}

export const api = {
  /** process 1 — model_2 modify */
  inpaintBackground: (b: { background: string; hole: Rect; width: number; height: number }) => post<string>('/api/inpaint-background', b),
  /** processes 2–4 — model_1 expand */
  expand: (b: { activity: string; theme: string; context?: string }) => post<PromptDetails>('/api/expand', b),
  /** process 2 — model_2 generate */
  generateEnvironment: (b: { maskedBackgrounds: string; preserved: Rect[]; generationPrompt: string; layout: VideoLayout }) => post<string>('/api/generate-environment', b),
  /** processes 3–4 — model_3 modify */
  restyle: (b: { source: string; prompt: string; structure: number; layout: VideoLayout }) => post<string>('/api/restyle', b),
  /** process 5 — model_4 modify */
  editRegion: (b: { environment: string; region: Rect; instruction: string }) => post<string>('/api/edit-region', b),
  /** processes 2–5 — model_5 extract */
  segment: (b: { environment: string; svg?: string; layout: VideoLayout }) => post<SegmentPolygon[]>('/api/segment', b),
};
