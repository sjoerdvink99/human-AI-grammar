// Small disk cache for HTTP fetches and embeddings (one JSON file per key bucket).
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";

const DIR = path.resolve(".cache");
mkdirSync(DIR, { recursive: true });

function file(key: string) {
  return path.join(DIR, createHash("sha1").update(key).digest("hex") + ".json");
}

export const diskCache = {
  get<T>(key: string): T | undefined {
    const f = file(key);
    if (!existsSync(f)) return undefined;
    try {
      return JSON.parse(readFileSync(f, "utf8")) as T;
    } catch {
      return undefined;
    }
  },
  set(key: string, value: unknown) {
    writeFileSync(file(key), JSON.stringify(value));
  },
};

const UA = "SystemX-research-prototype/0.1";
let lastOpenAlex = 0;

/** GET with disk cache, retries, and gentle pacing for OpenAlex. Returns null on 404. */
export async function cachedFetch(url: string, kind: "json" | "text"): Promise<any> {
  const key = `http:${kind}:${url}`;
  const hit = diskCache.get<{ v: any }>(key);
  if (hit) return hit.v;
  for (let attempt = 0; attempt < 4; attempt++) {
    if (url.includes("api.openalex.org")) {
      const wait = lastOpenAlex + 120 - Date.now();
      lastOpenAlex = Math.max(Date.now(), lastOpenAlex + 120);
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    }
    try {
      const res = await fetch(url, { headers: { "User-Agent": UA }, redirect: "follow", signal: AbortSignal.timeout(30_000) });
      if (res.status === 404) {
        diskCache.set(key, { v: null });
        return null;
      }
      if (res.status === 429 || res.status >= 500) {
        await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
        continue;
      }
      if (!res.ok) return null;
      const v = kind === "json" ? await res.json() : await res.text();
      diskCache.set(key, { v });
      return v;
    } catch {
      await new Promise((r) => setTimeout(r, 800 * 2 ** attempt));
    }
  }
  return null;
}
