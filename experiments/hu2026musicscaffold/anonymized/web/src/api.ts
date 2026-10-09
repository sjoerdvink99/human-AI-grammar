import type { LibraryPreset, PatchEdit, Phrases, ReferenceStyle, Rendering, SoundSpec, Suggestion } from "../../shared/types.ts";

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: res.statusText }));
  if (!res.ok) throw new Error(data.error ?? res.statusText);
  return data as T;
}

export const api = {
  library: (): Promise<LibraryPreset[]> => fetch("/api/library").then((r) => r.json()),
  expand: (request: string) => post<{ spec: SoundSpec; phrases: Phrases }>("/api/expand", { request }),
  validateSpec: (spec: SoundSpec) => post<SoundSpec>("/api/validate-spec", { spec }),
  describe: (spec: SoundSpec, phrases: Phrases, suggestions: Suggestion[]) =>
    post<{ phrases: Phrases }>("/api/describe", { spec, phrases, suggestions }),
  match: (spec: SoundSpec, phrases: Phrases) => post<{ presetId: string; reason: string; patch: string }>("/api/match", { spec, phrases }),
  planEdits: (spec: SoundSpec, phrases: Phrases, patch: string, suggestions: Suggestion[]) =>
    post<{ edits: PatchEdit[] }>("/api/plan-edits", { spec, phrases, patch, suggestions }),
  apply: (patch: string, edits: PatchEdit[], name: string) =>
    post<{ patch: string; applied: PatchEdit[]; rejected: string[] }>("/api/apply", { patch, edits, name }),
  render: (patch: string) => post<Rendering>("/api/render", { patch }),
  reference: (spec: SoundSpec, style: ReferenceStyle, patch: string) =>
    post<Rendering & { style: ReferenceStyle }>("/api/reference", { spec, style, patch }),
  compare: (spec: SoundSpec, candidateHash: string, referenceHash: string, patch: string) =>
    post<{ evaluation: string; suggestions: Suggestion[] }>("/api/compare", { spec, candidateHash, referenceHash, patch }),
};
