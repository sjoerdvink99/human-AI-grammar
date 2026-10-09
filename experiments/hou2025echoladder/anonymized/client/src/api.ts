import type { Asset, Category, LibraryStatus, Session } from "../../shared/types";

async function j<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { headers: { "Content-Type": "application/json" }, ...init });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error ?? r.statusText);
  return body as T;
}
const post = <T = unknown>(url: string, body?: unknown) => j<T>(url, { method: "POST", body: JSON.stringify(body ?? {}) });

export type LibraryResponse = LibraryStatus & { assets: Asset[]; categories: Category[] };

export const api = {
  session: () => j<Session>("/api/session"),
  library: () => j<LibraryResponse>("/api/library"),
  relabel: () => post("/api/library/relabel"),
  request: (instruction: string) => post("/api/request", { instruction }),
  refine: (id: string) => post(`/api/proposals/${id}/refine`),
  apply: (id: string) => post(`/api/proposals/${id}/apply`),
  edit: (e: { id: string; x?: number; y?: number; rotation?: number; remove?: boolean }) => post("/api/scene/edit", e),
  place: (assetId: string) => post("/api/scene/place", { assetId }),
  reset: () => post("/api/reset"),
};
export const thumbUrl = (assetId: string) => `/api/assets/${assetId}/thumb.png`;
