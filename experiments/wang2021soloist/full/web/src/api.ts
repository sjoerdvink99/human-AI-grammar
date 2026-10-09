// Typed client for tool_1 (Python analysis server). Names follow design identifiers.

export interface Note { start: number; end: number; midi: number; name: string }
export interface Region { id: string; start: number; end: number; label: string; origin: string }
export type Stage = "New" | "Learning" | "Practicing" | "Polishing" | "Aced";
export interface ErrorInterval {
  start: number; end: number; kind: "wrong" | "missed" | "extra";
  expected: string | null; played: string | null;
}
export interface Attempt {
  id: string; region_id: string; created: number; provider: string; duration: number;
  target_notes: Note[]; performed_notes: Note[]; offset: number;
  auto_score: number | null; override_score: number | null;
  error_intervals: ErrorInterval[]; message?: string | null;
}
export interface Step { key: string; label: string; state: "pending" | "running" | "done" | "error"; provider: string | null; seconds: number | null }
export interface Tutorial {
  id: string; title: string; status: "processing" | "ready" | "error"; error?: string;
  created: number; duration?: number; steps: Step[];
  regions: Region[]; reference_notes: Note[]; attempts: Attempt[];
  region_stages: Record<string, Stage>; regions_version?: number;
}
export interface Match { region_id: string; similarity: number }

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let msg = `${res.status} ${res.statusText}`;
    try { msg = (await res.json()).detail ?? msg; } catch { /* not json */ }
    throw new Error(typeof msg === "string" ? msg : JSON.stringify(msg));
  }
  return res.json() as Promise<T>;
}

const jsonInit = (method: string, body: unknown): RequestInit => ({
  method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
});

export const mediaUrl = (tid: string, name: "video" | "audio.wav" | "voice.wav" | "instrument.wav") =>
  `/api/tutorials/${tid}/media/${name}`;
export const recordingUrl = (tid: string, aid: string) => `/api/tutorials/${tid}/attempts/${aid}/recording`;

export const api = {
  config: () => fetch("/api/config").then(json<{ provider: string; fallback: boolean }>),
  list: () => fetch("/api/tutorials").then(json<Pick<Tutorial, "id" | "title" | "status" | "created" | "duration">[]>),
  get: (tid: string) => fetch(`/api/tutorials/${tid}`).then(json<Tutorial>),
  create: (video: File, title: string) => {
    const fd = new FormData();
    fd.append("video", video);
    fd.append("title", title);
    return fetch("/api/tutorials", { method: "POST", body: fd }).then(json<{ id: string }>);
  },
  putRegions: (tid: string, regions: Region[]) =>
    fetch(`/api/tutorials/${tid}/regions`, jsonInit("PUT", { regions }))
      .then(json<{ regions: Region[]; region_stages: Record<string, Stage>; regions_version: number }>),
  match: (tid: string, query_region_id: string, threshold: number, transpose: boolean) =>
    fetch(`/api/tutorials/${tid}/match`, jsonInit("POST", { query_region_id, threshold, transpose }))
      .then(json<{ query_region_id: string; matched_regions: Match[] }>),
  targetNotes: (tid: string, rid: string) =>
    fetch(`/api/tutorials/${tid}/regions/${rid}/target_notes`).then(json<{ region: Region; target_notes: Note[] }>),
  attempt: (tid: string, rid: string, blob: Blob, filename: string) => {
    const fd = new FormData();
    fd.append("recording", blob, filename);
    return fetch(`/api/tutorials/${tid}/regions/${rid}/attempts`, { method: "POST", body: fd })
      .then(json<{ attempt: Attempt; region_stages: Record<string, Stage> }>);
  },
  overrideScore: (tid: string, aid: string, score: number | null) =>
    fetch(`/api/tutorials/${tid}/attempts/${aid}/score`, jsonInit("PUT", { score }))
      .then(json<{ attempt: Attempt; region_stages: Record<string, Stage> }>),
};

export const effectiveScore = (a: Attempt) => a.override_score ?? a.auto_score;

export const fmtTime = (s: number) => {
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  return `${m}:${r.toFixed(1).padStart(4, "0")}`;
};

export const STAGE_COLORS: Record<Stage, string> = {
  New: "#9aa3ad", Learning: "#e5534b", Practicing: "#e89b2c", Polishing: "#3d8fd6", Aced: "#2f9e5b",
};
