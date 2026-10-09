import type { LibraryHit, Model3D, SvgImage } from '../shared/types';

async function json<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
  return body as T;
}

/** [model_1 generate]~ — one candidate. */
export const model1Generate = (prompt: string, variant: number, signal?: AbortSignal) =>
  fetch('/api/model1/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt, variant }),
    signal,
  }).then((r) => json<SvgImage>(r));

/** [model_2 generate]~ */
export const model2Generate = (svg: string, title: string, sceneContext: string, signal?: AbortSignal) =>
  fetch('/api/model2/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ svg, title, sceneContext }),
    signal,
  }).then((r) => json<Model3D>(r));

/** [tool_4 execute] search */
export const tool4Search = (query: string) =>
  fetch(`/api/library/search?q=${encodeURIComponent(query)}`).then((r) => json<LibraryHit[]>(r));

/** [tool_4 execute] fetch asset */
export const tool4Fetch = (id: string) =>
  fetch(`/api/library/asset/${encodeURIComponent(id)}`).then((r) => json<Model3D>(r));
