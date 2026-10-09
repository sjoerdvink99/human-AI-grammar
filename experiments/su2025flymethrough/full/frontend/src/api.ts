// Typed state mirroring the design's representations (identifiers without version suffix).

export type Point = { x: number; y: number; positive: boolean }; // annotation_points (normalized)
export type Poly = [number, number][]; // masks (normalized polygon)

export type VideoFrame = { index: number; file: string; time: number }; // video_frames
export type CameraPose = {
  R: number[][]; t: number[]; center: number[]; f: number; cx: number; cy: number; w: number; h: number;
}; // camera_poses

export type Annotation = {
  id: string;
  frame: number;
  object_type: string; // object_types
  description: string;
  points_history: Point[][]; // annotation_points_1, _2, ...
  masks_history: Poly[]; // masks per refinement round
  mask: Poly; // masks
  object_seen: string;
  confirmed: boolean; // confirmed_masks
  propagated: { frame: number; polygon: Poly }[]; // propagated_masks
};

export type BoundingBox = {
  id: string; annotation_id: string; object_type: string; description: string;
  center: [number, number, number]; size: [number, number, number]; yaw: number;
  num_points: number; frames_used: number[]; mesh_hit_ratio: number;
}; // bounding_boxes

export type Job = { kind: string; running: boolean; message: string; progress: number; error: string | null };

export type Project = {
  id: string; name: string; created: number; job: Job | null;
  drone_video: string | null;
  video_frames: VideoFrame[];
  camera_poses: Record<string, CameraPose>;
  reconstruction: { registered: number; total_frames: number; mesh_faces: number; points: number } | null;
  selected_frames: number[];
  annotations: Annotation[];
  bounding_boxes: BoundingBox[];
  metric_scale: number | null;
};

export type MeshData = {
  vertices: number[]; faces: number[]; colors: number[]; points: number[]; point_colors: number[];
}; // mesh

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, init);
  if (!r.ok) {
    let msg = r.statusText;
    try { msg = (await r.json()).detail ?? msg; } catch { /* ignore */ }
    throw new Error(typeof msg === "string" ? msg : JSON.stringify(msg));
  }
  return r.json();
}
const json = (method: string, body: unknown): RequestInit => ({
  method, headers: { "content-type": "application/json" }, body: JSON.stringify(body),
});

export const api = {
  list: () => req<{ id: string; name: string; created: number; frames: number; facilities: number }[]>("/api/projects"),
  get: (id: string) => req<Project>(`/api/projects/${id}`),
  presets: () => req<string[]>("/api/presets"),
  upload: (file: File, name: string) => {
    const fd = new FormData();
    fd.append("video", file);
    fd.append("name", name);
    return req<Project>("/api/projects", { method: "POST", body: fd });
  },
  sample: () => req<Project>("/api/projects/sample", { method: "POST" }),
  mesh: (id: string) => req<MeshData>(`/api/projects/${id}/mesh`),
  depth: (id: string, frame: number) => req<number[][]>(`/api/projects/${id}/depth/${frame}`),
  setSelected: (id: string, frames: number[]) => req<Project>(`/api/projects/${id}/selected_frames`, json("PUT", { frames })),
  annotate: (id: string, body: { frame: number; object_type: string; description: string; points: Point[] }) =>
    req<Annotation>(`/api/projects/${id}/annotations`, json("POST", body)),
  refine: (id: string, aid: string, points: Point[]) =>
    req<Annotation>(`/api/projects/${id}/annotations/${aid}/refine`, json("POST", { points })),
  patch: (id: string, aid: string, body: Partial<{ object_type: string; description: string; confirmed: boolean; revert_to: number }>) =>
    req<Annotation>(`/api/projects/${id}/annotations/${aid}`, json("PATCH", body)),
  remove: (id: string, aid: string) => req<unknown>(`/api/projects/${id}/annotations/${aid}`, { method: "DELETE" }),
  localize: (id: string) => req<Project>(`/api/projects/${id}/localize`, { method: "POST" }),
};

export const frameUrl = (pid: string, f: VideoFrame) => `/api/projects/${pid}/frames/${f.file}`;

// Stable colour per facility type.
const PALETTE = ["#e6194b", "#3cb44b", "#4363d8", "#f58231", "#911eb4", "#42d4f4", "#f032e6", "#bfef45", "#469990", "#9a6324", "#800000", "#000075"];
export function typeColor(t: string): string {
  let h = 0;
  for (const c of t.toLowerCase()) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}
