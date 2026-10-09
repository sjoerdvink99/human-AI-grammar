import type {
  AskResult, ClipResult, FollowupResult, IngestStatus, MemoryQueryResult, ObserveResult, SessionMemory,
} from '../../shared/types';

async function json<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => ({ error: res.statusText }));
  if (!res.ok) throw new Error(body.error ?? res.statusText);
  return body as T;
}
const post = <T,>(url: string, body: unknown) =>
  fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(json<T>);
const postPcm = <T,>(url: string, pcm: Float32Array) =>
  fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: pcm.buffer as ArrayBuffer }).then(json<T>);

export const api = {
  listRecipes: () => fetch('/api/recipes').then(json<{ recipeId: string; title: string; stage: string }[]>),
  uploadRecipe: (file: File, title: string) => {
    const fd = new FormData();
    fd.append('video', file);
    fd.append('title', title);
    return fetch('/api/recipes', { method: 'POST', body: fd }).then(json<IngestStatus>);
  },
  recipeStatus: (id: string) => fetch(`/api/recipes/${id}`).then(json<IngestStatus>),
  uploadRecipeAudio: (id: string, pcm: Float32Array) => postPcm<{ ok: true }>(`/api/recipes/${id}/audio`, pcm),
  uploadKeyframes: (id: string, frames: Blob[], times: number[]) => {
    const fd = new FormData();
    frames.forEach((b, i) => fd.append('frames', b, `${i}.jpg`));
    fd.append('times', JSON.stringify(times));
    return fetch(`/api/recipes/${id}/keyframes`, { method: 'POST', body: fd }).then(json<{ ok: true }>);
  },
  createSession: (recipeId: string) => post<SessionMemory>('/api/sessions', { recipeId }),
  observe: (sid: string, frame: Blob) => {
    const fd = new FormData();
    fd.append('frame', frame, 'frame.jpg');
    return fetch(`/api/sessions/${sid}/observe`, { method: 'POST', body: fd }).then(json<ObserveResult>);
  },
  transcribe: (pcm: Float32Array) => postPcm<{ text: string }>('/api/transcribe', pcm),
  ask: (sid: string, query: string) => post<AskResult>(`/api/sessions/${sid}/ask`, { query }),
  followup: (sid: string, followup_text: string, answer: string) =>
    post<FollowupResult>(`/api/sessions/${sid}/followup`, { followup_text, answer }),
  memory: (sid: string, memory_query: string) => post<MemoryQueryResult>(`/api/sessions/${sid}/memory`, { memory_query }),
  clip: (recipeId: string, clip_query: string) => post<ClipResult>(`/api/recipes/${recipeId}/clip`, { clip_query }),
};
