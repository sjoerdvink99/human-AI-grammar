import type { State } from "../server/types";

export type AppState = Omit<State, "timelineHistory"> & {
  busy: { agent: boolean; step: boolean; trim: number | null; export: boolean };
};

export async function getState(): Promise<AppState> {
  const r = await fetch("/api/state");
  return r.json();
}

export async function post<T = unknown>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error ?? "request failed");
  return data as T;
}

export async function uploadVideos(files: FileList) {
  const fd = new FormData();
  for (const f of Array.from(files)) fd.append("videos", f);
  const r = await fetch("/api/videos", { method: "POST", body: fd });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error ?? "upload failed");
}

export const fmt = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;
