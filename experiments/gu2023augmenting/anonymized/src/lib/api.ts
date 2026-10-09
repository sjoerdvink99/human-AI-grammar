import type { SessionStatus } from '../../shared/types.ts';

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? res.statusText);
  return res.json();
}

export const api = {
  upload(file: File, grid: number) {
    const fd = new FormData();
    fd.append('image', file);
    fd.append('grid', String(grid));
    return fetch('/api/sessions', { method: 'POST', body: fd }).then(json<SessionStatus>);
  },
  sample(grid: number) {
    return fetch('/api/sessions/sample', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ grid }) }).then(json<SessionStatus>);
  },
  get(id: string) {
    return fetch(`/api/sessions/${id}`).then(json<SessionStatus>);
  },
  rerun(id: string) {
    return fetch(`/api/sessions/${id}/rerun`, { method: 'POST' }).then(json<SessionStatus>);
  },
  cropUrl(id: string, r: { row: number; col: number; span: number }, max = 1200) {
    return `/api/sessions/${id}/crop?row=${r.row}&col=${r.col}&span=${r.span}&max=${max}`;
  },
};
