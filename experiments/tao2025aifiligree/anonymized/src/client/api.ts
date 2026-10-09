import type {
  EditRequest, EditResponse, GenerateRequest, GenerateResponse, ImageArtifact, ReferenceRequest, ReferenceResponse,
} from '../shared/types';

async function post<T>(url: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data as T;
}

export const api = {
  generate: (b: GenerateRequest, s?: AbortSignal) => post<GenerateResponse>('/api/generate', b, s),
  reference: (b: ReferenceRequest, s?: AbortSignal) => post<ReferenceResponse>('/api/reference', b, s),
  edit: (b: EditRequest, s?: AbortSignal) => post<EditResponse>('/api/edit', b, s),
  importSvg: (svg: string, title: string) =>
    post<{ image: ImageArtifact }>('/api/import', { image: { svg, title, id: crypto.randomUUID() } }),
};

export const svgUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

export function downloadSvg(img: ImageArtifact) {
  const a = document.createElement('a');
  a.href = svgUrl(img.svg);
  a.download = `${img.title.replace(/[^\w-]+/g, '_') || 'image'}.svg`;
  a.click();
}
