import type { DbEntry, Generation, InpaintingMask, ModifierFrequency, ScoredModifier } from "../../shared/types.ts";

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data as T;
}

export const api = {
  modifiers: async () => {
    const res = await fetch("/api/modifiers");
    return (await res.json()) as { modifierFrequencies: ModifierFrequency[]; popularModifiers: string[] };
  },
  refine: (initialPrompt: string) => post<{ prompt: string }>("/api/refine", { initialPrompt }),
  generate: (prompt: string, attentionFactors?: Record<number, number>) => post<Generation>("/api/generate", { prompt, attentionFactors }),
  similar: (selectedModifier: string) => post<{ similar: ScoredModifier[]; dissimilar: ScoredModifier[] }>("/api/modifiers/similar", { selectedModifier }),
  examples: (styleQueryModifiers: string[]) => post<{ examples: (DbEntry & { thumbnail: string })[] }>("/api/examples", { styleQueryModifiers }),
  inpaint: (svg: string, mask: InpaintingMask, inpaintingPrompt: string) => post<{ svg: string }>("/api/inpaint", { svg, mask, inpaintingPrompt }),
};

export const svgUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
