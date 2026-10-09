// `[tool_1 compose]`: each function composes one request record from the current state and sends it to one model operation.
import type { SemanticDimension } from './types';

async function post<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`/api/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as T;
}

/** modification_request / comparison_modification_request / regeneration_request */
export interface ModificationRequest {
  code: string;
  prompt: string;
  lineage: string[];
}
export const modify = (r: ModificationRequest) => post<{ code: string }>('modify', r);

/** autocomplete_request */
export interface AutocompleteRequest {
  code: string;
  prompt: string;
}
export const autocomplete = (r: AutocompleteRequest, signal?: AbortSignal) =>
  post<{ suggestions: string[] }>('autocomplete', r, signal);

export const semanticMap = (r: ModificationRequest) => post<{ semanticMap: SemanticDimension[] }>('semantic-map', r);

/** semantic_generation_request */
export interface SemanticGenerationRequest {
  code: string;
  prompt: string;
  semanticMap: SemanticDimension[];
}
export const semanticCode = (r: SemanticGenerationRequest) => post<{ code: string }>('semantic-code', r);

/** merge_request */
export const mergePrompt = (r: { codes: string[] }) => post<{ mergePrompt: string }>('merge-prompt', r);
export const mergeCode = (r: { codes: string[]; mergePrompt: string }) => post<{ code: string }>('merge-code', r);

/** extraction_request */
export const extract = (r: { code: string; prompt: string }) => post<{ code: string }>('extract', r);

/** comparison_request */
export const compare = (r: { codes: string[] }) => post<{ summary: string }>('compare', r);
