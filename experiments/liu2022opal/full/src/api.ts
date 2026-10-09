import type { GalleryItem, GenerateRequest, StyleMatch, Suggestions, ConceptKind } from "../shared/types.ts";

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data as T;
}

export interface AppConfig {
  defaultGenerationStyles: string[];
  defaultExplorerStyles: string[];
  kbStatus: "ready" | "building" | "error";
}

export const api = {
  config: () => req<AppConfig>("GET", "/api/config"),
  suggest: (article: string) => req<Suggestions>("POST", "/api/suggest", { article }),
  expand: (kind: ConceptKind, term: string) => req<{ concepts: string[] }>("POST", "/api/expand", { kind, term }),
  searchStyles: (query: string) => req<{ matches: StyleMatch[] }>("POST", "/api/styles/search", { query }),
  stylesForSubject: (subject: string) => req<{ matches: StyleMatch[] }>("POST", "/api/styles/for-subject", { subject }),
  generate: (r: GenerateRequest) => req<{ items: GalleryItem[] }>("POST", "/api/generate", r),
  gallery: () => req<{ items: GalleryItem[] }>("GET", "/api/gallery"),
  retry: (id: string) => req<GalleryItem>("POST", `/api/gallery/${id}/retry`),
  remove: (ids: string[]) => req<{ items: GalleryItem[] }>("DELETE", "/api/gallery", { ids }),
};
