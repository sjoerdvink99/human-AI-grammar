import type {
  DragRequest, GenerateRequest, InpaintRequest, RefineRequest, SchemeResponse, SchemesResponse,
} from "./domain/types";

async function post<T>(url: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  const json = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error((json as { error?: string }).error ?? `HTTP ${res.status}`);
  return json as T;
}

/** model_1 generate~ */
export const generateInitialScheme = (b: GenerateRequest, s?: AbortSignal) => post<SchemeResponse>("/api/generate", b, s);
/** model_2 modify~ → candidate_schemes* */
export const refineRegions = (b: RefineRequest, s?: AbortSignal) => post<SchemesResponse>("/api/refine", b, s);
/** model_2 modify~ (process 2) */
export const inpaintRegion = (b: InpaintRequest, s?: AbortSignal) => post<SchemeResponse>("/api/inpaint", b, s);
/** model_3 modify~ (process 3) */
export const dragEdit = (b: DragRequest, s?: AbortSignal) => post<SchemeResponse>("/api/drag", b, s);
