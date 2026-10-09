// tool_4 execute — 3D model search and retrieval API (deterministic).
//   search_query_1 → thumbnails_1*      (search)
//   thumbnail_1    → retrieved_model_1  (download)
// Backend: Poly Haven public API (CC0, no key). Downloads are cached in .cache/library/<id>/.
import { mkdir, writeFile, access } from 'node:fs/promises';
import path from 'node:path';
import { stem, tokenize } from './tool1_compose.ts';
import type { LibraryHit, RetrievedModel, SearchQuery } from '../shared/types.ts';

const API = 'https://api.polyhaven.com';
export const CACHE_DIR = path.resolve('.cache/library');

interface PolyAsset {
  name: string;
  tags?: string[];
  categories?: string[];
  category?: string;
  description?: string;
  dimensions?: number[];
  thumbnail_url?: string;
  authors?: Record<string, string>;
}

let catalogue: { at: number; assets: Record<string, PolyAsset> } | null = null;

async function getCatalogue(): Promise<Record<string, PolyAsset>> {
  if (catalogue && Date.now() - catalogue.at < 3600_000) return catalogue.assets;
  const res = await fetch(`${API}/assets?t=models`, { headers: { 'User-Agent': 'system-x-vr/0.1' } });
  if (!res.ok) throw new Error(`library API ${res.status}`);
  catalogue = { at: Date.now(), assets: (await res.json()) as Record<string, PolyAsset> };
  return catalogue.assets;
}

function dims(a: PolyAsset): [number, number, number] | null {
  return a.dimensions?.length === 3 ? (a.dimensions.map((d) => d / 1000) as [number, number, number]) : null;
}

export function scoreAsset(id: string, a: PolyAsset, q: SearchQuery): number {
  const nameTokens = new Set(tokenize(`${a.name} ${id.replace(/_/g, ' ')}`).map(stem));
  const tagTokens = new Set([...(a.tags ?? []), ...(a.categories ?? []), ...(a.category?.split(/[/\s]+/) ?? [])].flatMap((t) => tokenize(t)).map(stem));
  const descTokens = new Set(tokenize(a.description ?? '').map(stem));
  let match = 0;
  for (const t of q.terms) {
    if (nameTokens.has(t)) match += 5;
    else if (tagTokens.has(t)) match += 3;
    else if (descTokens.has(t)) match += 1;
  }
  if (match === 0) return 0; // must match the request itself; environment only re-ranks
  let boost = 0;
  for (const b of q.boosts.map(stem)) if (tagTokens.has(b) || descTokens.has(b)) boost += 0.5;
  return match + Math.min(boost, 2);
}

export async function search(q: SearchQuery, limit = 4): Promise<LibraryHit[]> {
  const assets = await getCatalogue();
  return Object.entries(assets)
    .map(([id, a]) => ({ id, a, s: scoreAsset(id, a, q) }))
    .filter((x) => x.s > 0)
    .sort((x, y) => y.s - x.s)
    .slice(0, limit)
    .map(({ id, a }) => ({
      id,
      name: a.name,
      thumbnailUrl: `/api/library/thumbnail/${id}`,
      dimensionsMeters: dims(a),
      license: 'CC0',
      author: Object.keys(a.authors ?? {}).join(', '),
    }));
}

const exists = (p: string) => access(p).then(() => true, () => false);

export async function download(id: string): Promise<RetrievedModel> {
  const assets = await getCatalogue();
  const asset = assets[id];
  if (!asset || !/^[A-Za-z0-9_-]+$/.test(id)) throw new Error('unknown asset');
  const dir = path.join(CACHE_DIR, id);
  const marker = path.join(dir, 'model.gltf');
  if (!(await exists(marker))) {
    const files = (await (await fetch(`${API}/files/${id}`)).json()) as {
      gltf?: Record<string, { gltf: { url: string; include?: Record<string, { url: string }> } }>;
    };
    const variant = files.gltf?.['1k'] ?? files.gltf?.['2k'] ?? Object.values(files.gltf ?? {})[0];
    if (!variant) throw new Error('asset has no glTF download');
    const fetchTo = async (url: string, rel: string) => {
      const target = path.resolve(dir, rel);
      if (!target.startsWith(dir + path.sep)) throw new Error('bad include path');
      const r = await fetch(url);
      if (!r.ok) throw new Error(`download failed ${r.status}`);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, Buffer.from(await r.arrayBuffer()));
    };
    await Promise.all(Object.entries(variant.gltf.include ?? {}).map(([rel, f]) => fetchTo(f.url, rel)));
    await fetchTo(variant.gltf.url, 'model.gltf'); // written last: marks a complete download
  }
  return { id, name: asset.name, gltfUrl: `/library-assets/${id}/model.gltf`, dimensionsMeters: dims(asset) };
}

/** Thumbnail proxy so previews can be drawn into the in-VR canvas panel without CORS issues. */
export async function thumbnail(id: string): Promise<{ type: string; body: Buffer }> {
  const assets = await getCatalogue();
  const a = assets[id];
  if (!a) throw new Error('unknown asset');
  const url = a.thumbnail_url ?? `https://cdn.polyhaven.com/asset_img/thumbs/${id}.png?width=256&height=256`;
  if (new URL(url).hostname !== 'cdn.polyhaven.com') throw new Error('unexpected thumbnail host');
  const r = await fetch(url);
  if (!r.ok) throw new Error(`thumbnail ${r.status}`);
  return { type: r.headers.get('content-type') ?? 'image/webp', body: Buffer.from(await r.arrayBuffer()) };
}
