import type { ChatMessage, FunctionCall, Plan, RankedVideo, TimelineClip, TrimResult, Video } from "../shared/types.ts";

async function post<T>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? `${r.status} ${r.statusText}`);
  return j as T;
}

export const api = {
  videos: async (): Promise<Video[]> => (await fetch("/api/videos")).json(),
  status: async (): Promise<{ embeddingBackend: string }> => (await fetch("/api/status")).json(),
  async uploadFootage(file: File, duration: number, frames: { time: number; blob: Blob }[]): Promise<Video> {
    const fd = new FormData();
    fd.append("video", file);
    fd.append("duration", String(duration));
    fd.append("frameTimes", JSON.stringify(frames.map((f) => f.time)));
    frames.forEach((f, i) => fd.append("frames", f.blob, `frame_${i}.jpg`));
    const r = await fetch("/api/videos", { method: "POST", body: fd });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error);
    return j;
  },
  retry: (id: number) => post(`/api/videos/${id}/retry`, {}),
  remove: async (id: number) => fetch(`/api/videos/${id}`, { method: "DELETE" }),
  plan: (body: { history: ChatMessage[]; command?: string; previousPlan?: Plan; revision?: string }) => post<Plan>("/api/plan", body),
  translate: (history: ChatMessage[], plan: Plan, nextAction: string) => post<FunctionCall>("/api/translate", { history, plan, nextAction }),
  execute: (functionCall: FunctionCall, timeline: TimelineClip[]) => post<ExecuteResult>("/api/execute", { functionCall, timeline }),
  trim: (videoId: number, command: string) => post<TrimResult>("/api/trim", { videoId, command }),
};

export type ExecuteResult =
  | { name: "footage_overview"; overview: string }
  | { name: "brainstorm_ideas"; ideas: string[] }
  | { name: "retrieve_videos"; query: string; ranked: RankedVideo[] }
  | { name: "storyboard"; storyboard: string; order: number[] };
