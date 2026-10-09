// JSON-file persistence: version records, the embedding cache, and the example-image cache.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { DbEntry, VersionRecord } from "../shared/types";

export const DATA_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "data");
mkdirSync(DATA_DIR, { recursive: true });

function load<T>(name: string, fallback: T): T {
  const file = path.join(DATA_DIR, name);
  if (!existsSync(file)) return fallback;
  try {
    return JSON.parse(readFileSync(file, "utf8")) as T;
  } catch {
    return fallback;
  }
}
function save(name: string, value: unknown) {
  writeFileSync(path.join(DATA_DIR, name), JSON.stringify(value));
}

export const diffusionDbEntries: DbEntry[] = load<DbEntry[]>("diffusiondb.json", []);

// ---------------- version_records (tool_1 compose / expand)
let versions: VersionRecord[] = load<VersionRecord[]>("versions.json", []);

export const listVersions = () => versions;

export function recordVersion(v: Omit<VersionRecord, "id" | "index" | "createdAt">): VersionRecord {
  const rec: VersionRecord = {
    ...v,
    id: `v${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    index: versions.length + 1,
    createdAt: new Date().toISOString(),
  };
  versions = [...versions, rec];
  save("versions.json", versions);
  return rec;
}

export function clearVersions() {
  versions = [];
  save("versions.json", versions);
}

// ---------------- modifier embedding cache (model_2 translate)
const embeddings: Record<string, number[]> = load("embeddings.json", {});
export const getEmbedding = (m: string) => embeddings[m.toLowerCase()];
export function putEmbeddings(map: Record<string, number[]>) {
  for (const [k, v] of Object.entries(map)) embeddings[k.toLowerCase()] = v;
  save("embeddings.json", embeddings);
}

// ---------------- example image cache (DiffusionDB images, generated lazily)
const exampleImages: Record<string, string> = load("example-images.json", {});
export const getExampleImage = (id: string) => exampleImages[id];
export function putExampleImage(id: string, svg: string) {
  exampleImages[id] = svg;
  save("example-images.json", exampleImages);
}
