// Typed client for the backend. Names follow the design's representations.

export interface CropItem {
  id: number;
  image: string;
  label: string;
  label_score: number;
  score?: number;
}

export interface Job {
  kind: string | null;
  running: boolean;
  message: string;
  progress: number;
  error: string;
  result: unknown;
}

export interface Settings {
  known_classes: string[];
  min_cosine: number;
  min_prob: number;
}

export interface ClassSummary {
  name: string;
  origin: string;
  trained: boolean;
  phrase_status: string;
  selected_phrases: number;
  curated_simple: number;
  curated_hard: number;
}

export interface AppState {
  settings: Settings;
  image_files: number;
  processed_images: number;
  crops: number;
  label_counts: Record<string, number>;
  unknown: number;
  classes: ClassSummary[];
  has_projection: boolean;
  job: Job;
  rounds: number;
}

export interface Ranges {
  simple: [number, number];
  hard: [number, number];
}

export interface NewClass {
  name: string;
  origin: string;
  example_ids: number[];
  phrase_prompt: string;
  raw_phrases: string;
  feature_phrases: string[];
  selected_phrases: string[];
  phrase_status: "idle" | "generating" | "ready" | "error";
  phrase_error: string;
  phrase_rounds: string[][];
  filter_ranges: Ranges | Record<string, never>;
  curated_simple: number[];
  curated_hard: number[];
  trained: boolean;
  training_summary: {
    phrases?: number;
    training_crops?: number;
    positive_sources?: number;
    negatives?: number;
    target_histogram?: number[];
    loss_curve?: number[];
    seconds?: number;
    init_vs_tuned_cosine?: number;
  };
}

export interface ProjectionPoint {
  id: number;
  x: number;
  y: number;
  cluster: number;
}

export interface ClassMetrics {
  precision: number;
  recall: number;
  f1: number;
  ap: number;
  val_pos: number;
  val_neg: number;
  held_out: boolean;
  detections: number;
}

export interface Metrics {
  round: number;
  trained: string | null;
  time: string;
  per_class: Record<string, ClassMetrics>;
  known: Record<string, { count: number; retention: number | null }>;
  overall: {
    macro_f1: number | null;
    mean_ap: number | null;
    known_retention: number | null;
    unknown_remaining: number;
    newly_recognised: number;
    crops: number;
  };
}

export interface ImageDetections {
  image: string;
  w: number;
  h: number;
  boxes: { id: number; box: [number, number, number, number]; label: string; score: number }[];
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(path, init);
  if (!r.ok) {
    let msg = r.statusText;
    try {
      const j = await r.json();
      msg = typeof j.detail === "string" ? j.detail : JSON.stringify(j.detail);
    } catch {
      /* ignore */
    }
    throw new Error(msg);
  }
  return r.json() as Promise<T>;
}

const post = <T,>(path: string, body?: unknown) =>
  req<T>(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const enc = encodeURIComponent;

export const api = {
  state: () => req<AppState>("/api/state"),
  saveSettings: (s: Settings) => post<Settings>("/api/settings", s),
  upload: (files: FileList) => {
    const fd = new FormData();
    Array.from(files).forEach((f) => fd.append("files", f));
    return req<{ saved: number }>("/api/images", { method: "POST", body: fd });
  },
  fetchSample: () => post<Job>("/api/images/sample"),
  process: () => post<Job>("/api/process"),
  reset: () => post("/api/reset"),
  // process 2
  clusters: () => req<{ k: number; points: ProjectionPoint[] }>("/api/clusters"),
  makeClusters: (k: number) => post<{ k: number; points: ProjectionPoint[] }>("/api/clusters", { k }),
  lasso: (polygon: [number, number][]) => post<CropItem[]>("/api/lasso", { polygon }),
  // process 3
  sample: (seed: number) => req<CropItem[]>(`/api/sample?n=48&seed=${seed}`),
  related: (id: number) => req<CropItem[]>(`/api/related/${id}?k=100`),
  // naming, processes 4 and 5
  createClass: (name: string, origin: string, example_ids: number[]) =>
    post<NewClass>("/api/classes", { name, origin, example_ids }),
  getClass: (name: string) => req<NewClass>(`/api/classes/${enc(name)}`),
  deleteClass: (name: string) => req(`/api/classes/${enc(name)}`, { method: "DELETE" }),
  regenerate: (name: string) => post(`/api/classes/${enc(name)}/phrases/generate`),
  selectPhrases: (name: string, selected: string[]) =>
    post<{ selected_phrases: string[] }>(`/api/classes/${enc(name)}/phrases/select`, { selected }),
  similarity: (name: string) => req<{ scores: number[]; ranges: Ranges }>(`/api/classes/${enc(name)}/similarity`),
  candidates: (name: string, r: Ranges) =>
    post<{ simple: CropItem[]; hard: CropItem[] }>(`/api/classes/${enc(name)}/candidates`, r),
  curate: (name: string, curated_simple: number[], curated_hard: number[]) =>
    post(`/api/classes/${enc(name)}/curate`, { curated_simple, curated_hard }),
  // processes 6 and 7
  train: (name: string) => post<Job>(`/api/classes/${enc(name)}/train`),
  metrics: () => req<Metrics[]>("/api/metrics"),
  detections: (label: string) => req<CropItem[]>(`/api/detections?label=${enc(label)}&n=60`),
  imageDetections: (image: string) => req<ImageDetections>(`/api/images/${enc(image)}/detections`),
};

export const cropUrl = (id: number) => `/files/crops/${id}.jpg`;
export const imageUrl = (image: string) => `/files/images/${encodeURIComponent(image)}`;
