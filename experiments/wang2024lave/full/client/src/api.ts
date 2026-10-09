import type { Video, Gallery } from '../../server/store';
import type { Timeline } from '../../server/timeline';
import type { AgentState } from '../../server/agent';

export type { Video, Gallery, Timeline, AgentState };
export type { ChatMessage } from '../../server/agent';
export type { Clip } from '../../server/timeline';

export interface AppState {
  videos: Video[];
  gallery: Gallery;
  timeline: Timeline;
  canUndo: boolean;
  lastEdit: string;
  agent: AgentState;
}

async function handle<T>(r: Response): Promise<T> {
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error ?? r.statusText);
  return body as T;
}

export const api = {
  state: () => fetch('/api/state').then((r) => handle<AppState>(r)),
  post: <T = AppState>(url: string, body: unknown = {}) =>
    fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) =>
      handle<T>(r),
    ),
  del: (url: string) => fetch(url, { method: 'DELETE' }).then((r) => handle<AppState>(r)),
  upload: (files: File[]) => {
    const fd = new FormData();
    files.forEach((f) => fd.append('files', f));
    return fetch('/api/videos', { method: 'POST', body: fd }).then((r) => handle<AppState>(r));
  },
};

/** URL of sampled frame i (0-based) of a video. */
export const frameUrl = (id: number, i: number) => `/media/frames/${id}/${String(i + 1).padStart(5, '0')}.jpg`;

export const fmt = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

/** Duration in seconds kept by a clip's trim bounds. */
export const clipSeconds = (c: { startFrame: number; endFrame: number }, v?: Video) =>
  Math.max(0, Math.min(c.endFrame + 1, v?.duration ?? c.endFrame + 1) - c.startFrame);
