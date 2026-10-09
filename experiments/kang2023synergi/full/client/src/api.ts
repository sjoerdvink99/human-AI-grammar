import type { Clip, OutlineNode, PaperSummary, RunSummary, ThreadRun, Work } from './types';

async function j<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as { error?: string }).error || `HTTP ${res.status}`);
  return body as T;
}
const post = (url: string, body: unknown) =>
  fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export const api = {
  state: () =>
    fetch('/api/state').then(j<{ papers: PaperSummary[]; clips: Clip[]; runs: RunSummary[]; outline: OutlineNode }>),
  uploadPaper: (file: File) =>
    fetch('/api/papers/upload', { method: 'POST', headers: { 'Content-Type': 'application/pdf' }, body: file }).then(
      j<PaperSummary>,
    ),
  openPaper: (query: string) => post('/api/papers/open', { query }).then(j<PaperSummary>),
  openReference: (ref: { work?: Work | null; raw?: string }) => post('/api/papers/open-reference', ref).then(j<PaperSummary>),
  pdfUrl: (paperId: string) => `/api/papers/${paperId}/pdf`,
  saveClip: (paperId: string, text: string, page?: number) =>
    post('/api/clips', { paperId, text, page }).then(j<{ clip: Clip; warning?: string; citedReferences: string[] }>),
  deleteClip: (id: string) => fetch(`/api/clips/${id}`, { method: 'DELETE' }).then(j),
  startRun: (clipIds: string[]) => post('/api/runs', { clipIds }).then(j<{ id: string }>),
  getRun: (id: string) => fetch(`/api/runs/${id}`).then(j<ThreadRun>),
  deleteRun: (id: string) => fetch(`/api/runs/${id}`, { method: 'DELETE' }).then(j),
  saveOutline: (outline: OutlineNode) =>
    fetch('/api/outline', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(outline) }),
};
