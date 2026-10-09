// Typed client for the server-side transformations.
import type {
  CandidateImage, ComposeRequest, LibraryHit, PrimitiveModel, RetrievedModel, SearchQuery,
} from '../shared/types.ts';

async function post<T>(url: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  const data = await res.json().catch(() => ({ error: res.statusText }));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data as T;
}

export const api = {
  // Process 2
  composeAugmentedPrompt: (req: ComposeRequest, s?: AbortSignal) =>
    post<{ augmentedPrompt: string }>('/api/genai/compose', req, s).then((r) => r.augmentedPrompt),
  generateImage: (augmentedPrompt: string, variant: number, s?: AbortSignal) =>
    post<CandidateImage>('/api/genai/image', { augmentedPrompt, variant }, s),
  removeBackground: (image: CandidateImage, s?: AbortSignal) =>
    post<CandidateImage & { removedLayers: number }>('/api/genai/remove-background', image, s),
  generateModel: (image: CandidateImage, s?: AbortSignal) => post<PrimitiveModel>('/api/genai/model', image, s),
  // Process 3
  composeSearchQuery: (req: ComposeRequest, s?: AbortSignal) =>
    post<{ searchQuery: SearchQuery }>('/api/library/compose', req, s).then((r) => r.searchQuery),
  search: (searchQuery: SearchQuery, s?: AbortSignal) =>
    post<{ thumbnails: LibraryHit[] }>('/api/library/search', { searchQuery }, s).then((r) => r.thumbnails),
  download: (id: string, s?: AbortSignal) => post<RetrievedModel>('/api/library/download', { id }, s),
};
