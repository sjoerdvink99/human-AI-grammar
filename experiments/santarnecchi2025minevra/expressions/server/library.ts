// tool_4 execute — 3D model library: search (search_query -> thumbnails) and download (thumbnail -> retrieved_model).
// Local bundled catalog by default; Sketchfab when SKETCHFAB_API_TOKEN is set.
import type { Asset, LibraryHit } from "../shared/types.ts";
import { CATALOG } from "./catalog.ts";

const TOKEN = () => process.env.SKETCHFAB_API_TOKEN;
export const libraryProvider = () => (TOKEN() ? "sketchfab" : "local");

/** Deterministic keyword scoring over names and tags. */
export function searchLocal(query: string, limit = 8): LibraryHit[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const scored = CATALOG.map((e) => {
    const name = e.model.name.toLowerCase();
    let score = 0;
    for (const w of words) {
      const stem = w.replace(/(es|s)$/, "");
      if (name === w) score += 5;
      if (name.split(" ").some((t) => t === w || t === stem)) score += 3;
      if (e.tags.some((t) => t === w || t === stem)) score += 2;
      else if (stem.length > 2 && e.tags.some((t) => t.includes(stem))) score += 1;
    }
    return { e, score };
  })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map(({ e }) => ({
    id: e.id,
    name: e.model.name,
    provider: "local",
    thumbnail: `/api/library/local/${e.id}/thumbnail.svg`,
  }));
}

export async function search(query: string): Promise<LibraryHit[]> {
  if (libraryProvider() === "local") return searchLocal(query);
  const url = `https://api.sketchfab.com/v3/search?type=models&downloadable=true&count=12&q=${encodeURIComponent(query)}`;
  const res = await fetch(url, { headers: { Authorization: `Token ${TOKEN()}` } });
  if (!res.ok) throw new Error(`Sketchfab search failed: ${res.status}`);
  const data = (await res.json()) as {
    results: { uid: string; name: string; user?: { displayName?: string }; thumbnails?: { images?: { url: string; width: number }[] } }[];
  };
  return data.results.map((r) => {
    const imgs = (r.thumbnails?.images ?? []).sort((a, b) => a.width - b.width);
    const thumb = imgs.find((i) => i.width >= 256) ?? imgs[imgs.length - 1];
    return { id: r.uid, name: r.name, provider: "sketchfab", thumbnail: thumb?.url, author: r.user?.displayName };
  });
}

export async function download(provider: string, id: string): Promise<Asset> {
  if (provider === "local") {
    const e = CATALOG.find((c) => c.id === id);
    if (!e) throw new Error("unknown model " + id);
    return { kind: "primitives", model: structuredClone(e.model) };
  }
  if (provider !== "sketchfab" || !TOKEN()) throw new Error("Sketchfab is not configured");
  const res = await fetch(`https://api.sketchfab.com/v3/models/${encodeURIComponent(id)}/download`, {
    headers: { Authorization: `Token ${TOKEN()}` },
  });
  if (!res.ok) throw new Error(`Sketchfab download failed: ${res.status}`);
  const data = (await res.json()) as { glb?: { url: string }; gltf?: { url: string } };
  if (data.glb?.url) return { kind: "gltf", url: data.glb.url, name: id };
  throw new Error("this model has no .glb download; pick another result");
}
