/** Application state, named after the design's identifiers (r1…r32). Persisted as JSON. */
import fs from "node:fs";
import path from "node:path";

export const DATA_DIR = path.resolve(process.env.DATA_DIR ?? "data");
export const SCENE_DIR = path.join(DATA_DIR, "scenes");
export const CROP_DIR = path.join(DATA_DIR, "crops");
const STATE_FILE = path.join(DATA_DIR, "state.json");

/** r3 — fixed category set assigned by model_2 */
export const CATEGORIES = [
  "animal", "person", "plant", "vehicle", "food", "object", "shape", "building", "text", "unusable",
] as const;
export type Category = (typeof CATEGORIES)[number];

/** r1 — a scene image */
export interface Scene { id: string; file: string; width: number; height: number; extracted: boolean }

/** r2 crop (+ r3 category, + r5 embedding once computed) */
export interface Crop {
  id: string;
  sceneId: string;
  file: string;
  box: [number, number, number, number]; // x0,y0,x1,y1 in scene pixels
  caption: string;
  category?: Category; // r3
  embedding?: number[]; // r5
}

/** r20 */
export interface Thresholds { posMin: number; negMax: number; maxPerGroup: number }

export interface Concept {
  name: string; // r10
  source: "map" | "example"; // which process produced r10 (P2 or P3)
  seedIds: string[]; // r9 or r13
  phrasePrompt?: string; // r14
  phrasesRaw?: string; // r15
  phrases?: string[]; // r16
  keptPhrases?: string[]; // r17
  relevance?: Record<string, number>; // r18
  thresholds?: Thresholds; // r20
  positives?: string[]; // r23
  negatives?: string[]; // r24
  textEmbeddings?: { text: string; vector: number[] }[]; // r25
  textPrior?: number[]; // r26
  training?: { cropId: string; label: number; split: "train" | "test" }[]; // r27 + r28
  model?: { weights: number[]; bias: number; trainedAt: string }; // r29 + r30
  metrics?: { name: string; value: number }[]; // r31
}

export interface AppState {
  scenes: Scene[]; // r1
  crops: Crop[]; // r2
  r4Ids: string[]; // r4 — usable crops
  clusters?: Record<string, number>; // r6
  projection?: Record<string, [number, number]>; // coordinates behind r7
  concept?: Concept;
  job?: { name: string; done: number; total: number; error?: string; running: boolean };
}

function empty(): AppState {
  return { scenes: [], crops: [], r4Ids: [] };
}

fs.mkdirSync(SCENE_DIR, { recursive: true });
fs.mkdirSync(CROP_DIR, { recursive: true });

export const state: AppState = fs.existsSync(STATE_FILE)
  ? { ...empty(), ...JSON.parse(fs.readFileSync(STATE_FILE, "utf8")) }
  : empty();
if (state.job?.running) state.job = { ...state.job, running: false, error: "interrupted by restart" };

let saveTimer: NodeJS.Timeout | undefined;
export function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => fs.writeFileSync(STATE_FILE, JSON.stringify(state)), 100);
}

export function reset() {
  Object.assign(state, empty(), { clusters: undefined, projection: undefined, concept: undefined, job: undefined });
  for (const d of [SCENE_DIR, CROP_DIR]) for (const f of fs.readdirSync(d)) fs.unlinkSync(path.join(d, f));
  save();
}

export const usableCrops = () => {
  const ids = new Set(state.r4Ids);
  return state.crops.filter((c) => ids.has(c.id) && c.embedding);
};
