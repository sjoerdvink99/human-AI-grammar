import express from "express";
import multer from "multer";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { MEDIA_DIR, addVideo, assignVideoId, getVideo, listVideos, removeVideo, updateVideo } from "./library.ts";
import { enqueueIngest } from "./processes/ingest.ts";
import { removeFromVectorStore } from "./processes/vectorStore.ts";
import { executeFunctionCall, generatePlan, translateAction } from "./processes/agent.ts";
import { trimClip } from "./processes/trimming.ts";
import { embeddingBackend } from "./embed.ts";
import type { Frame, Video } from "../shared/types.ts";

const app = express();
app.use(express.json({ limit: "5mb" }));
app.use("/media", express.static(MEDIA_DIR));

const upload = multer({
  storage: multer.diskStorage({
    destination: MEDIA_DIR,
    filename: (_req, file, cb) => cb(null, `${crypto.randomUUID()}${path.extname(file.originalname) || ".bin"}`),
  }),
  limits: { fileSize: 2 * 1024 ** 3 },
});

const wrap =
  (fn: (req: express.Request, res: express.Response) => Promise<unknown>) =>
  (req: express.Request, res: express.Response) =>
    fn(req, res).catch((e) => {
      console.error(e);
      res.status(500).json({ error: (e as Error).message });
    });

app.get("/api/status", (_req, res) => res.json({ embeddingBackend }));
app.get("/api/videos", (_req, res) => res.json(listVideos()));

// Process 1 entry: footage_1 + sampled_frames_1 (extracted in the browser) are uploaded together.
app.post(
  "/api/videos",
  upload.fields([{ name: "video", maxCount: 1 }, { name: "frames", maxCount: 64 }]),
  wrap(async (req, res) => {
    const files = req.files as Record<string, Express.Multer.File[]>;
    const video = files.video?.[0];
    if (!video) return res.status(400).json({ error: "video file missing" });
    const times: number[] = JSON.parse(req.body.frameTimes ?? "[]");
    const frames: Frame[] = (files.frames ?? []).map((f, i) => ({ index: i, time: times[i] ?? 0, url: `/media/${f.filename}` }));
    if (frames.length === 0) return res.status(400).json({ error: "no frames sampled" });
    const v: Video = {
      videoId: assignVideoId(), // tool_1 assign
      filename: video.originalname,
      url: `/media/${video.filename}`,
      duration: Number(req.body.duration) || 0,
      frames,
      status: "uploaded",
    };
    addVideo(v);
    enqueueIngest(v.videoId);
    res.json(v);
  }),
);

app.post("/api/videos/:id/retry", (req, res) => {
  const id = Number(req.params.id);
  if (!getVideo(id)) return res.status(404).end();
  updateVideo(id, { status: "uploaded", error: undefined });
  enqueueIngest(id);
  res.json({ ok: true });
});

app.delete("/api/videos/:id", (req, res) => {
  const id = Number(req.params.id);
  const v = getVideo(id);
  if (!v) return res.status(404).end();
  for (const u of [v.url, ...v.frames.map((f) => f.url)]) fs.rm(path.join(MEDIA_DIR, path.basename(u)), () => {});
  removeVideo(id);
  removeFromVectorStore(id);
  res.json({ ok: true });
});

app.post("/api/plan", wrap(async (req, res) => res.json(await generatePlan(req.body))));
app.post("/api/translate", wrap(async (req, res) => res.json(await translateAction(req.body.history, req.body.plan, req.body.nextAction))));
app.post("/api/execute", wrap(async (req, res) => res.json(await executeFunctionCall(req.body.functionCall, req.body.timeline ?? []))));
app.post("/api/trim", wrap(async (req, res) => res.json(await trimClip(Number(req.body.videoId), String(req.body.command ?? "")))));

if (process.env.NODE_ENV === "production") {
  const dist = path.resolve("dist");
  app.use(express.static(dist));
  app.get("*", (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const PORT = Number(process.env.PORT ?? 3001);
app.listen(PORT, () => console.log(`server on http://localhost:${PORT}`));
