// HTTP client for the backend model and history endpoints.
import type { PromptDetails, Region, SavedDesign, VideoLayout } from './types';

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({ error: res.statusText }));
  if (!res.ok) throw new Error(json.error ?? res.statusText);
  return json as T;
}

export const api = {
  expand: (b: {
    kind: 'blend' | 'upload' | 'restyle';
    activity?: string;
    theme?: string;
    instruction?: string;
    settings?: unknown;
    participantCount?: number;
  }) => post<PromptDetails>('/api/model/expand', b),
  fillBackground: (image: string, width: number, height: number) =>
    post<{ svg: string }>('/api/model/fill-background', { image, width, height }),
  generate: (image: string, prompt: string, width: number, height: number) =>
    post<{ svg: string }>('/api/model/generate', { image, prompt, width, height }),
  modify: (image: string, prompt: string, strength: number, width: number, height: number) =>
    post<{ svg: string }>('/api/model/modify', { image, prompt, strength, width, height }),
  inpaint: (image: string, region: Region, instruction: string) =>
    post<{ svg: string }>('/api/model/inpaint', { image, region, instruction }),
  foreground: (image: string, width: number, height: number) =>
    post<{ objects: { label: string; polygon: [number, number][] }[] }>('/api/model/foreground', { image, width, height }),
  history: async (): Promise<SavedDesign[]> => (await fetch('/api/history')).json(),
  save: (b: { activity: string; theme: string; prompt: string; environment: string; layout: VideoLayout }) =>
    post<SavedDesign>('/api/history', b),
};
