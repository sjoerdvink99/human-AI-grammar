import type { DragEditRequest, GenerateRequest, RegionEditRequest, SvgImage, VariantsRequest } from '../../shared/types.ts';

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data as T;
}

export const api = {
  generate: (b: GenerateRequest) => post<SvgImage>('/api/generate', b), // model_1 generate
  variants: (b: VariantsRequest) => post<SvgImage[]>('/api/variants', b), // model_2 modify -> r13*
  regionEdit: (b: RegionEditRequest) => post<SvgImage>('/api/region-edit', b), // model_2 modify -> r17
  dragEdit: (b: DragEditRequest) => post<SvgImage>('/api/drag-edit', b), // model_3 modify -> r20
};
