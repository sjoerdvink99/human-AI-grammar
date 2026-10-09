import type { CrossAttention } from "../../shared/crossAttention";
import type { DbEntry, MaskDab, ModifierFrequency, VersionRecord } from "../../shared/types";

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `${res.status} ${res.statusText}`);
  return data as T;
}

export const api = {
  modifiers: () => req<{ popularModifiers: string[]; modifierFrequencies: ModifierFrequency[] }>("GET", "/api/modifiers"),
  optimize: (initialPrompt: string) => req<{ prompt: string }>("POST", "/api/optimize", { initialPrompt }),
  generate: (prompt: string, factors?: Record<number, number>) =>
    req<{ svg: string; tokens: string[]; crossAttention: CrossAttention }>("POST", "/api/generate", { prompt, factors }),
  replaceSuggestions: (selectedModifier: string) =>
    req<{
      selectedModifier: string;
      selectedEmbedding: number[];
      similar: { modifier: string; distance: number }[];
      dissimilar: { modifier: string; distance: number }[];
    }>("POST", "/api/replace-suggestions", { selectedModifier }),
  examples: (styleQueryModifiers: string[]) =>
    req<{ examples: (DbEntry & { matched: string[]; hasImage: boolean })[] }>("POST", "/api/examples", { styleQueryModifiers }),
  exampleImage: (id: string) => req<{ svg: string }>("GET", `/api/examples/${encodeURIComponent(id)}/image`),
  inpaint: (svg: string, mask: MaskDab[], inpaintingPrompt: string) =>
    req<{ svg: string }>("POST", "/api/inpaint", { svg, mask, inpaintingPrompt }),
  versions: () => req<{ versions: VersionRecord[] }>("GET", "/api/versions"),
  recordVersion: (v: Omit<VersionRecord, "id" | "index" | "createdAt">) => req<VersionRecord>("POST", "/api/versions", v),
  clearVersions: () => req<{ ok: boolean }>("DELETE", "/api/versions"),
};

export const svgUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
