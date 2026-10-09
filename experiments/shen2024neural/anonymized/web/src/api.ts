// Client for model operations. One endpoint per [model_n op] in the design.
import type { Rect, Segment, SpatialLabel } from '../../shared/types';
import { measureUnion, normalizeSvg } from './svgdom';

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`/api/model/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data as T;
}

const svgOut = async (path: string, body: unknown) => normalizeSvg((await post<{ svg: string }>(path, body)).svg);

export interface Guide {
  name: string;
  description: string;
  svg: string;
}

export const api = {
  /** P2 [model_1 generate]~ r5 -> r6_1 */
  textToImage: (prompt: string) => svgOut('model_1/generate', { prompt }),
  /** P10 [model_1 modify]~ r6 + r30 -> r6_2 */
  inpaint: (svg: string, mask: Rect[]) => svgOut('model_1/modify-region', { svg, mask }),
  /** P13 [model_1 modify]~ r6 + r31 -> r6_5 */
  edit: (svg: string, instruction: string) => svgOut('model_1/modify-instruction', { svg, instruction }),
  /** P3/P4/P5 [model_2 generate]~ guides + prompt -> r10 / r14 / r19 */
  guidedGenerate: (guides: Guide[], prompt: string) => svgOut('model_2/generate', { guides, prompt }),
  /** P12 [model_2 modify]~ r6 -> r6_4 */
  variation: (svg: string) => svgOut('model_2/modify', { svg }),
  /** P11 [model_4 expand]~ r6 -> r6_3 */
  expand: (svg: string) => svgOut('model_4/expand', { svg }),
  /** P14 [model_7 translate]~ r6 -> r32 */
  toTexture: (svg: string) => svgOut('model_7/translate', { svg }),
  /** P16 [model_6 generate]~ r1_3 + r34 -> r35 */
  layoutToImage: (layout: string, labels: SpatialLabel[]) => svgOut('model_6/generate', { layout, labels }),
  /** P18 [model_9 generate]~ r39 -> r40 */
  textToObject: (prompt: string) => svgOut('model_9/generate', { prompt }),

  /** P7/P8/P9 [model_3 extract] image (+ region) -> r23*; bboxes re-measured from the elements. */
  async segment(svg: string, region?: Rect): Promise<Segment[]> {
    const { segments } = await post<{ segments: Segment[] }>('model_3/extract', { svg, region });
    return segments.map((s) => ({ ...s, bbox: measureUnion(svg, s.elementIds) ?? s.bbox }));
  },
  /** P17 [model_5 extract] r6 + r36 -> r37 */
  depth: (svg: string, k: number, candidates: string[]) => post<{ depth: Record<string, number> }>('model_5/extract', { svg, k, candidates }).then((r) => r.depth),
  /** P15 [model_8 extract] r6 -> foreground ids (r33 built from them) */
  foreground: (svg: string) => post<{ foreground: string[] }>('model_8/extract', { svg }).then((r) => r.foreground),
};
