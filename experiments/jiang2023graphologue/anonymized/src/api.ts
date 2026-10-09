async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok || data.error) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data as T;
}

export const api = {
  generate: (b: { question: string; instructions: string }) => post<{ prompt: string; paragraphs: string[] }>("/api/generate", b),
  repair: (b: { items: { index: number; annotated: string; errors: string[] }[]; knownEntities: string[] }) =>
    post<{ results: { index: number; prompt: string; annotated?: string; error?: string }[] }>("/api/repair", b),
  secondOpinion: (b: { question: string; paragraphs: string[] }) =>
    post<{ results: { prompt: string; annotated?: string; error?: string }[] }>("/api/second-opinion", b),
  formalize: (b: { plains: string[] }) => post<{ results: { prompt: string; code?: string; error?: string }[] }>("/api/formalize", b),
  followup: (b: { question: string; paragraphs: string[]; selection: string; kind: string; nextEntity: number; knownEntities: string[] }) =>
    post<{ prompt: string; paragraph: string }>("/api/followup", b),
  expand: (b: { question: string; paragraph: string; nextEntity: number }) => post<{ prompt: string; paragraphs: string[] }>("/api/expand", b),
  more: (b: { question: string; paragraphs: string[]; kind: string; nextEntity: number; knownEntities: string[] }) =>
    post<{ prompt: string; paragraphs: string[] }>("/api/more", b),
};
