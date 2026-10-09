import type { ReferenceImage } from "./state";

async function json<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as { error?: string }).error || `HTTP ${res.status}`);
  return body as T;
}

export async function searchImages(q: string) {
  return json<{ results: ReferenceImage[]; offline: boolean }>(await fetch(`/api/search?q=${encodeURIComponent(q)}`));
}

export interface RenderResult {
  svg: string;
  durationMs?: number;
}

export async function postRender(endpoint: string, body: unknown): Promise<RenderResult> {
  return json<RenderResult>(
    await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  );
}
