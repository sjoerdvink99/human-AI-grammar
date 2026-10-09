import type {
  ExtractKind, ExtractResultMap, LayoutRecord, ObjectRecord, ObjectRequest, Rect, RegionInstruction, SceneObjectRecord,
  SceneRequest, LayoutRequest,
} from '../shared/types.ts';

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data as T;
}

/** model_2 extract */
export const extract = <K extends ExtractKind>(kind: K, transcript: string, context = '') =>
  post<{ request: ExtractResultMap[K] }>('/api/extract', { kind, transcript, context }).then((r) => r.request);

/** model_3 generate */
export const generateObjects = (request: ObjectRequest, region: Rect | null) =>
  post<{ candidates: ObjectRecord[] }>('/api/generate/object', { request, region }).then((r) => r.candidates);
export const generateScene = (request: SceneRequest) =>
  post<{ objects: SceneObjectRecord[] }>('/api/generate/scene', { request }).then((r) => r.objects);
export const generateLayout = (request: LayoutRequest) =>
  post<{ regions: LayoutRecord[] }>('/api/generate/layout', { request }).then((r) => r.regions);
export const generateRegions = (instructions: RegionInstruction[]) =>
  post<{ objects: SceneObjectRecord[] }>('/api/generate/regions', { instructions }).then((r) => r.objects);

/** model_4 translate: text -> audio; falls back to browser speech synthesis. */
export async function speak(text: string): Promise<string | null> {
  try {
    const res = await fetch('/api/tts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) });
    if (!res.ok) throw new Error('tts unavailable');
    const url = URL.createObjectURL(await res.blob());
    await new Audio(url).play().catch(() => undefined);
    return url;
  } catch {
    if ('speechSynthesis' in window) window.speechSynthesis.speak(new SpeechSynthesisUtterance(text));
    return null;
  }
}
