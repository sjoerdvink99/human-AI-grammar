import express, { type Request, type Response } from "express";
import multer from "multer";
import path from "node:path";
import fs from "node:fs";
import { DATA_DIR, EXPORT_DIR, FRAME_DIR, VIDEO_DIR, save, state, updateTimeline } from "./store.js";
import { assignId, composeGallery, processVideo } from "./processes.js";
import { agentRespond, decideStep } from "./agent.js";
import { round, trimClip } from "./functions.js";
import { render } from "./media.js";
import type { Clip, Resolution } from "./types.js";

const app = express();
app.use(express.json());
app.use("/media/videos", express.static(VIDEO_DIR));
app.use("/media/frames", express.static(FRAME_DIR));
app.use("/media/exports", express.static(EXPORT_DIR));

/** In-flight work, so the UI can show loading states for generative steps. */
const busy: { agent: boolean; step: boolean; trim: number | null; export: boolean } = { agent: false, step: false, trim: null, export: false };

function handler(fn: (req: Request) => Promise<unknown> | unknown) {
  return async (req: Request, res: Response) => {
    try {
      const out = await fn(req);
      res.json(out ?? { ok: true });
    } catch (e) {
      res.status(400).json({ error: e instanceof Error ? e.message : String(e) });
    }
  };
}

app.get("/api/state", (_req, res) => res.json({ ...state, timelineHistory: undefined, busy }));

// ---- Process 1 + 2: upload triggers processing and indexing
const upload = multer({
  storage: multer.diskStorage({
    destination: VIDEO_DIR,
    filename: (_req, file, cb) => cb(null, `${Date.now()}_${Math.random().toString(36).slice(2, 7)}${path.extname(file.originalname) || ".mp4"}`),
  }),
  fileFilter: (_req, file, cb) =>
    cb(null, file.mimetype.startsWith("video/") || /\.(mp4|mov|m4v|webm|mkv|avi)$/i.test(file.originalname)),
});
app.post("/api/videos", upload.array("videos", 30), handler((req) => {
  const files = (req.files as Express.Multer.File[]) ?? [];
  if (!files.length) throw new Error("no video files received");
  const vids = files.map((f) => assignId(f.filename, f.originalname)); // tool_1 assign (r5)
  state.videos.push(...vids);
  composeGallery();
  save();
  // Process sequentially in the background so model calls don't pile up.
  (async () => { for (const v of vids) await processVideo(v); })();
  return { ids: vids.map((v) => v.id) };
}));
app.post("/api/videos/:id/retry", handler((req) => {
  const v = state.videos.find((x) => x.id === Number(req.params.id));
  if (!v) throw new Error("video not found");
  v.error = undefined;
  void processVideo(v);
}));

// ---- Process 3: chat / plan (and the plan-feedback loop)
app.post("/api/chat", handler(async (req) => {
  const { message, mode } = req.body as { message?: string; mode?: "message" | "feedback" };
  if (!message?.trim()) throw new Error("message is empty");
  if (busy.agent || busy.step) throw new Error("the assistant is busy");
  busy.agent = true;
  try { return await agentRespond(message.trim(), mode === "feedback" ? "feedback" : "message"); }
  finally { busy.agent = false; }
}));
app.post("/api/chat/clear", handler(() => { state.chat = []; state.plan = []; save(); }));

// ---- Process 4: run / skip the next plan action
app.post("/api/plan/step", handler(async (req) => {
  const decision = (req.body as { decision?: string }).decision;
  if (decision !== "run" && decision !== "skip") throw new Error("decision must be run or skip");
  if (busy.step || busy.agent) throw new Error("the assistant is busy");
  busy.step = true;
  try { await decideStep(decision); } finally { busy.step = false; }
}));

// ---- Process 8: add selected gallery videos (r30) to the timeline
app.post("/api/timeline/add", handler((req) => {
  const ids = (req.body as { videoIds?: number[] }).videoIds ?? [];
  const vids = ids.map((id) => state.videos.find((v) => v.id === id && v.status === "ready"));
  if (!ids.length || vids.some((v) => !v)) throw new Error("select processed videos to add");
  updateTimeline((t) => ({
    ...t,
    clips: [...t.clips, ...vids.map((v): Clip => ({ clipId: state.nextClipId++, videoId: v!.id, start: 0, end: round(v!.duration) }))],
  }));
}));

// ---- Process 10: manual reorder of the timeline
app.post("/api/timeline/reorder", handler((req) => {
  const ids = (req.body as { clipIds?: number[] }).clipIds ?? [];
  const cur = state.timeline.clips;
  if (ids.length !== cur.length || !cur.every((c) => ids.includes(c.clipId))) throw new Error("reorder must include every clip once");
  updateTimeline((t) => ({ ...t, clips: ids.map((id) => t.clips.find((c) => c.clipId === id)!) }));
}));

// ---- Process 11: AI trim of the selected clip (r39) from a user request (r42)
app.post("/api/timeline/trim-ai", handler(async (req) => {
  const { clipId, request } = req.body as { clipId?: number; request?: string };
  if (typeof clipId !== "number" || !request?.trim()) throw new Error("clipId and request required");
  if (busy.trim !== null) throw new Error("a trim is already running");
  busy.trim = clipId;
  try { return await trimClip(clipId, request.trim()); } finally { busy.trim = null; }
}));

// ---- Process 12: manual trim adjustment (r45_1 → r45_2)
app.post("/api/timeline/trim", handler((req) => {
  const { clipId, start, end } = req.body as { clipId?: number; start?: number; end?: number };
  const clip = state.timeline.clips.find((c) => c.clipId === clipId);
  if (!clip || typeof start !== "number" || typeof end !== "number") throw new Error("clipId, start, end required");
  const dur = state.videos.find((v) => v.id === clip.videoId)!.duration;
  const s = Math.max(0, Math.min(start, dur)), e = Math.max(0, Math.min(end, dur));
  if (e - s < 0.2) throw new Error("segment must be at least 0.2s");
  updateTimeline((t) => ({ ...t, clips: t.clips.map((c) => (c.clipId === clipId ? { ...c, start: round(s), end: round(e) } : c)) }));
}));

// ---- Process 13: delete selected clips (r47*) → r29_7; Process 14: keep or undo (r48) → r29_8
app.post("/api/timeline/delete", handler((req) => {
  const ids = (req.body as { clipIds?: number[] }).clipIds ?? [];
  if (!ids.length) throw new Error("select clips to delete");
  const before = updateTimeline((t) => ({ ...t, clips: t.clips.filter((c) => !ids.includes(c.clipId)) }));
  state.pendingDeletion = { before, removed: before.clips.length - state.timeline.clips.length };
  save();
}));
app.post("/api/timeline/deletion", handler((req) => {
  const decision = (req.body as { decision?: string }).decision;
  const pending = state.pendingDeletion;
  if (!pending) throw new Error("nothing to decide");
  if (decision === "undo") updateTimeline(() => structuredClone(pending.before));
  else if (decision !== "keep") throw new Error("decision must be keep or undo");
  state.pendingDeletion = undefined;
  save();
}));
// ---- Process 15: export (r49 resolution) → r50 rendered video
app.post("/api/export", handler(async (req) => {
  const resolution = (req.body as { resolution?: Resolution }).resolution;
  if (!resolution || !["480p", "720p", "1080p"].includes(resolution)) throw new Error("resolution must be 480p, 720p or 1080p");
  if (busy.export) throw new Error("an export is already running");
  busy.export = true;
  try {
    const file = await render(state.timeline.clips, state.videos, resolution);
    state.exports.unshift({ file, resolution, createdAt: new Date().toISOString() });
    save();
    return { file };
  } finally { busy.export = false; }
}));

const dist = path.resolve("dist");
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api|media).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const PORT = Number(process.env.PORT ?? 3001);
app.listen(PORT, () => console.log(`server on http://localhost:${PORT} (data in ${DATA_DIR})`));
