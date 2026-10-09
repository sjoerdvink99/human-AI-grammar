import type {
  CellFeatures,
  CellRelevance,
  CellSelection,
  Notebook,
  PipelineEvent,
  Slide,
  SlideSettings,
  TitleCandidate,
} from '../../shared/types';

async function json<T>(res: Response): Promise<T> {
  const body = await res.json();
  if (!res.ok) throw new Error(body.error ?? res.statusText);
  return body as T;
}
const post = (url: string, body: unknown) =>
  fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export const loadSample = () => fetch('/api/sample').then((r) => json<Notebook>(r));
export const parseNotebook = (ipynb: unknown, name: string) => post('/api/notebook/parse', { ipynb, name }).then((r) => json<Notebook>(r));
export const analyzeNotebook = (notebook: Notebook) =>
  post('/api/analyze', { notebook }).then((r) => json<{ features: CellFeatures[]; relevance: CellRelevance }>(r));
export const refreshSlide = (notebook: Notebook, slide: Slide, cellSelection: CellSelection) =>
  post('/api/refresh', { notebook, slide, cellSelection }).then((r) => json<{ slide: Slide; changes: string[] }>(r));

/** Streams pipeline events (NDJSON) and resolves with the generated slide. */
export async function generateSlide(
  args: { notebook: Notebook; relevance: CellRelevance; cellSelection: CellSelection; settings: SlideSettings },
  onEvent: (e: PipelineEvent) => void,
  signal?: AbortSignal,
): Promise<{ slide: Slide; titleCandidates: TitleCandidate[] }> {
  const res = await post('/api/generate', args);
  if (!res.body) throw new Error('No response body');
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let result: { slide: Slide; titleCandidates: TitleCandidate[] } | null = null;
  signal?.addEventListener('abort', () => reader.cancel());
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      if (msg.type === 'event') onEvent(msg);
      else if (msg.type === 'result') result = { slide: msg.slide, titleCandidates: msg.titleCandidates };
      else if (msg.type === 'error') throw new Error(msg.message);
    }
  }
  if (!result) throw new Error(signal?.aborted ? 'Cancelled' : 'Generation ended without a result');
  return result;
}
