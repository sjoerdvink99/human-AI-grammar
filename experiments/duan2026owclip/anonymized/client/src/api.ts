// Client mirror of the server state (identifiers follow design.json: r1…r32).
export type Category = string;
export interface Scene { id: string; file: string; width: number; height: number; extracted: boolean }
export interface Crop { id: string; sceneId: string; file: string; caption: string; category?: Category; embedding?: number[] }
export interface Thresholds { posMin: number; negMax: number; maxPerGroup: number }
export interface Concept {
  name: string;
  source: "map" | "example";
  seedIds: string[];
  phrasePrompt?: string;
  phrasesRaw?: string;
  phrases?: string[];
  keptPhrases?: string[];
  relevance?: Record<string, number>;
  thresholds?: Thresholds;
  positives?: string[];
  negatives?: string[];
  textEmbeddings?: { text: string; vector: number[] }[];
  textPrior?: number[];
  training?: { cropId: string; label: number; split: "train" | "test" }[];
  model?: { weights: number[]; bias: number; trainedAt: string };
  metrics?: { name: string; value: number }[];
}
export interface AppState {
  descriptors: string[];
  scenes: Scene[];
  crops: Crop[];
  r4Ids: string[];
  clusters?: Record<string, number>;
  projection?: Record<string, [number, number]>;
  concept?: Concept;
  job?: { name: string; done: number; total: number; error?: string; running: boolean };
  histogram?: { x0: number; x1: number; count: number }[];
}

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const init: RequestInit = { method };
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) {
    init.body = JSON.stringify(body);
    init.headers = { "Content-Type": "application/json" };
  }
  const r = await fetch(url, init);
  const j = await r.json();
  if (!r.ok) throw new Error(j.error ?? r.statusText);
  return j as T;
}
export const api = {
  get: <T = AppState>(url: string) => req<T>("GET", url),
  post: <T = AppState>(url: string, body?: unknown) => req<T>("POST", url, body ?? {}),
  upload: (files: FileList) => {
    const fd = new FormData();
    for (const f of Array.from(files)) fd.append("images", f);
    return req<AppState>("POST", "/api/scenes", fd);
  },
};

export const cropUrl = (c: Crop) => `/files/crops/${c.file}`;
export const sceneUrl = (s: Scene) => `/files/scenes/${s.file}`;
export const CLUSTER_COLORS = ["#2563eb", "#ea580c", "#16a34a", "#9333ea", "#dc2626", "#0891b2", "#ca8a04", "#db2777", "#4b5563", "#65a30d", "#7c3aed", "#0d9488"];
