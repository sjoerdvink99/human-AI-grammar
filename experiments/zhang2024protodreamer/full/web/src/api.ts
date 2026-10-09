// Client for the model steps. Each endpoint is one [model op] of the design.
async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({ error: res.statusText }));
  if (!res.ok) throw new Error(json.error || res.statusText);
  return json as T;
}

export interface Bbox { x: number; y: number; w: number; h: number }

/** [model_1 generate]~ */
export const model1Generate = (b: { captured_image: string; styled_prompt: string; width: number; height: number }) =>
  post<{ initial_scheme: string; description: string }>('/api/model1/generate', b);

/** [model_2 modify]~ */
export const model2Modify = (b: {
  base: string;
  width: number;
  height: number;
  regions: { id: string; prompt: string; mask_png: string; bbox: Bbox }[];
  control_weight: number;
}) => post<{ scheme: string; description: string }>('/api/model2/inpaint', b);

/** [model_3 modify]~ */
export const model3Modify = (b: {
  scheme: string;
  width: number;
  height: number;
  anchors: { x: number; y: number }[];
  displacements: { dx: number; dy: number }[];
}) => post<{ adjusted_scheme: string; description: string }>('/api/model3/drag', b);
