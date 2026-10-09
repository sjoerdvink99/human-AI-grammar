/**
 * P1: (r1_1: instruction language) -> [tool_3 match] -> (r2_1: artifact visual)*
 * Matches a text query against a public image index (Openverse, no key needed).
 * If the index is unreachable, falls back to procedurally generated images so
 * the app stays usable offline.
 */
import { randomUUID } from "node:crypto";

export interface ReferenceImage {
  id: string;
  title: string;
  /** same-origin URL so the browser can read pixels */
  src: string;
  creator?: string;
  license?: string;
  sourceUrl?: string;
}

/** Only URLs we returned from a search may be proxied. */
const proxyable = new Map<string, string>();

export async function matchImages(query: string, page = 1): Promise<{ results: ReferenceImage[]; offline: boolean }> {
  const q = query.trim().slice(0, 200);
  if (!q) return { results: [], offline: false };
  try {
    const url = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&page_size=20&page=${page}&mature=false`;
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000), headers: { "User-Agent": "system-x-prototype" } });
    if (!res.ok) throw new Error(`index returned ${res.status}`);
    const data = (await res.json()) as {
      results: { id: string; title?: string; url: string; thumbnail?: string; creator?: string; license?: string; foreign_landing_url?: string }[];
    };
    const results = data.results.map((r) => {
      const key = randomUUID();
      proxyable.set(key, r.thumbnail || r.url);
      return {
        id: r.id,
        title: r.title || "untitled",
        src: `/api/image/${key}`,
        creator: r.creator,
        license: r.license,
        sourceUrl: r.foreign_landing_url,
      };
    });
    if (results.length) return { results, offline: false };
    return { results: [], offline: false };
  } catch {
    return { results: fallbackImages(q), offline: true };
  }
}

export async function proxyImage(key: string): Promise<{ body: Buffer; type: string } | null> {
  const url = proxyable.get(key);
  if (!url) return null;
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000), redirect: "follow" });
  const type = res.headers.get("content-type") || "";
  if (!res.ok || !type.startsWith("image/")) return null;
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > 8_000_000) return null;
  return { body: buf, type };
}

/** Deterministic, seeded procedural images as an offline stand-in for the index. */
function fallbackImages(q: string): ReferenceImage[] {
  let seed = [...q].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const out: ReferenceImage[] = [];
  for (let i = 0; i < 8; i++) {
    const hue = Math.floor(rnd() * 360);
    const shapes = Array.from({ length: 6 }, () => {
      const h = (hue + Math.floor(rnd() * 120) - 60 + 360) % 360;
      const x = Math.floor(rnd() * 400), y = Math.floor(rnd() * 300);
      const r = 30 + Math.floor(rnd() * 90);
      return rnd() > 0.5
        ? `<circle cx="${x}" cy="${y}" r="${r}" fill="hsl(${h},70%,${40 + Math.floor(rnd() * 30)}%)"/>`
        : `<rect x="${x}" y="${y}" width="${r * 1.5}" height="${r}" rx="12" fill="hsl(${h},60%,${35 + Math.floor(rnd() * 35)}%)"/>`;
    }).join("");
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360"><rect width="480" height="360" fill="hsl(${hue},40%,88%)"/>${shapes}<text x="12" y="348" font-family="sans-serif" font-size="16" fill="#333">${escapeXml(q)} #${i + 1}</text></svg>`;
    out.push({
      id: `offline-${i}`,
      title: `${q} (offline sample ${i + 1})`,
      src: `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`,
      license: "generated",
    });
  }
  return out;
}

function escapeXml(s: string) {
  return s.replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c]!);
}
