// Thin client for the server endpoints (one per transformation).
import type { Keywords, ScoredDescription, SearchPage } from "../../shared/types.ts";

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data as T;
}

export const api = {
  upload: async (file: File) => {
    const fd = new FormData();
    fd.append("image", file);
    const res = await fetch("/api/upload", { method: "POST", body: fd });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    return data as { id: string; url: string };
  },
  caption: (src: { uploadId?: string; url?: string }) => post<{ caption: string }>("/api/caption", src),
  brainstorm: (b: { designInstruction: string; creativeScores: number[]; imageCaption?: string; baseDescription?: string }) =>
    post<{ descriptions: ScoredDescription[] }>("/api/brainstorm", b),
  keywords: (descriptions: string[]) => post<{ keywords: Keywords[] }>("/api/keywords", { descriptions }),
  image: (description: string, keywords?: Keywords) => post<{ imageUrl: string }>("/api/image", { description, keywords }),
  search: async (q: string, offset = 0): Promise<SearchPage> => {
    const res = await fetch(`/api/search?${new URLSearchParams({ q, offset: String(offset) })}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    return data;
  },
  combine: (b: { ideaDescription: string; searchKeyword: string; referenceCaption: string; creativeScores: number[] }) =>
    post<{ descriptions: ScoredDescription[] }>("/api/combine", b),
  refine: (b: { ideaDescription: string; refinementInstruction: string; creativeScores: number[] }) =>
    post<{ descriptions: ScoredDescription[] }>("/api/refine", b),
};
