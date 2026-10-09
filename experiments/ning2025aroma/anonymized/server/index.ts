import express, { type NextFunction, type Request, type Response } from "express";
import fs from "node:fs/promises";
import path from "node:path";
import multer from "multer";
import { transcribeCommand, warmUpAsr } from "./asr.ts";
import { listVideos, loadVideo, runProcess1 } from "./pipeline.ts";
import {
  answerFromPrompt,
  answerHistory,
  classifyQuestion,
  classifyRefinement,
  describeScene,
  evaluateProgress,
  generateFeedback,
  locateClip,
  modifyAnswer,
} from "./processes.ts";
import { DATA_DIR, UPLOADS_DIR, ensureDirs, newId, videoDir, videoUrl, writeJson } from "./store.ts";
import { composeAnswerPrompt } from "./tools/tool1.ts";
import * as tool6 from "./tools/tool6.ts";
import type { VideoAsset, VideoIndex } from "./types.ts";

await ensureDirs();
const app = express();
app.use(express.json({ limit: "1mb" }));
const upload = multer({ dest: UPLOADS_DIR, limits: { fileSize: 2 * 1024 ** 3 } });

const h = (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) =>
  fn(req, res).catch(next);

async function requireIndex(videoId: string): Promise<VideoIndex> {
  const { index } = await loadVideo(videoId);
  if (!index) throw Object.assign(new Error("video is not indexed yet"), { status: 409 });
  return index;
}
const str = (v: unknown, name: string) => {
  if (typeof v !== "string" || !v.trim()) throw Object.assign(new Error(`${name} is required`), { status: 400 });
  return v.trim();
};

// ---------- Process 1: upload r1 and index it ----------
app.post(
  "/api/videos",
  upload.fields([{ name: "video", maxCount: 1 }, { name: "subtitles", maxCount: 1 }]),
  h(async (req, res) => {
    const files = req.files as Record<string, Express.Multer.File[]>;
    const v = files?.video?.[0];
    if (!v) throw Object.assign(new Error("video file is required"), { status: 400 });
    const id = newId();
    const dir = videoDir(id);
    await fs.mkdir(dir, { recursive: true });
    const ext = path.extname(v.originalname).toLowerCase() || ".mp4";
    const dest = path.join(dir, `video${ext}`);
    await fs.rename(v.path, dest);
    const sub = files.subtitles?.[0];
    if (sub) await fs.rename(sub.path, path.join(dir, "subtitles.txt"));
    const r1: VideoAsset = { id, filename: v.originalname, path: dest, url: `${videoUrl(id)}/video${ext}`, title: v.originalname, duration: 0, createdAt: new Date().toISOString() };
    await writeJson(path.join(dir, "video.json"), r1);
    runProcess1(r1).catch((e) => console.error("process 1 failed:", e));
    res.json({ asset: r1 });
  }),
);
app.get("/api/videos", h(async (_req, res) => res.json(await listVideos())));
app.get("/api/videos/:id", h(async (req, res) => res.json(await loadVideo(String(req.params.id)))));
app.post(
  "/api/videos/:id/reindex",
  h(async (req, res) => {
    const { asset } = await loadVideo(String(req.params.id));
    if (!asset) throw Object.assign(new Error("not found"), { status: 404 });
    runProcess1(asset).catch((e) => console.error("process 1 failed:", e));
    res.json({ ok: true });
  }),
);

// ---------- Sessions (r9) ----------
app.post("/api/sessions", h(async (req, res) => res.json(await tool6.createSession(str(req.body.videoId, "videoId")))));
app.get("/api/sessions/:id", h(async (req, res) => res.json(await tool6.loadSession(String(req.params.id)))));

// ---------- [tool_3 translate]: instruction audio → instruction language ----------
app.post(
  "/api/transcribe",
  upload.single("audio"),
  h(async (req, res) => {
    if (!req.file) throw Object.assign(new Error("audio is required"), { status: 400 });
    try {
      res.json({ text: await transcribeCommand(req.file.path) });
    } finally {
      fs.rm(req.file.path, { force: true });
    }
  }),
);

// ---------- Process 2: check-in on the user's workspace ----------
app.post(
  "/api/sessions/:id/checkin",
  upload.single("snapshot"),
  h(async (req, res) => {
    if (!req.file) throw Object.assign(new Error("snapshot image is required"), { status: 400 });
    let r9 = await tool6.loadSession(String(req.params.id));
    const r7 = await requireIndex(r9.videoId);
    const snapDir = path.join(DATA_DIR, "snapshots", r9.id);
    await fs.mkdir(snapDir, { recursive: true });
    const name = `${Date.now()}.jpg`;
    const r8Path = path.join(snapDir, name);
    await fs.rename(req.file.path, r8Path);
    const note = typeof req.body.note === "string" ? req.body.note : undefined;

    const r10 = await describeScene(r8Path, r7, r9, note); // model_3 extract~
    const r11 = await evaluateProgress(r7, r10, r9); // model_3 evaluate
    r9 = await tool6.recordProgress(r9, { at: new Date().toISOString(), snapshotUrl: `/media/snapshots/${r9.id}/${name}`, sceneDescription: r10, evaluation: r11 }); // tool_6 compose → r9_2
    const r12 = await generateFeedback(r10, r9, r7); // model_4 generate~
    r9 = await tool6.attachFeedback(r9, r12);
    res.json({ r10, r11, r12, session: r9 });
  }),
);

// ---------- Process 3: ask a question ----------
app.post(
  "/api/sessions/:id/ask",
  h(async (req, res) => {
    const r15 = str(req.body.question, "question");
    let r9 = await tool6.loadSession(String(req.params.id));
    const r7 = await requireIndex(r9.videoId);
    const r10 = r9.progress.at(-1)?.sceneDescription ?? null;
    const r16 = await classifyQuestion(r15, r7); // model_4 assign
    const r17 = tool6.matchContext(r15, r16, r7, r9, r10); // tool_6 match
    const r18 = composeAnswerPrompt(r15, r16, r17); // tool_1 compose
    const r19 = await answerFromPrompt(r18); // model_4 generate~
    const { session, entry } = await tool6.recordAnswer(r9, { kind: "question", question: r15, questionType: r16, prompt: r18, answer: r19 }); // tool_6 compose → r9_3
    r9 = session;
    res.json({ r15, r16, r17, r18, r19, entry, session: r9 });
  }),
);

// ---------- Process 4: refine the last answer (loop) ----------
app.post(
  "/api/sessions/:id/refine",
  h(async (req, res) => {
    const r22 = str(req.body.instruction, "instruction");
    const entryId = str(req.body.entryId, "entryId");
    const r9 = await tool6.loadSession(String(req.params.id));
    const entry = r9.dialogue.find((d) => d.id === entryId);
    if (!entry) throw Object.assign(new Error("answer not found"), { status: 404 });
    const r19 = entry.versions.at(-1)!.text;
    const r23 = await classifyRefinement(r22, r19); // model_4 assign
    const r19next = await modifyAnswer(r19, r22, r23, r9); // model_4 modify~
    const out = await tool6.recordRefinement(r9, entryId, { at: new Date().toISOString(), text: r19next, instruction: r22, refinement: r23 }); // tool_6 compose
    res.json({ r22, r23, r19: r19next, entry: out.entry, session: out.session });
  }),
);

// ---------- Process 5: ask about the session history ----------
app.post(
  "/api/sessions/:id/history",
  h(async (req, res) => {
    const r26 = str(req.body.question, "question");
    const r9 = await tool6.loadSession(String(req.params.id));
    const r27 = tool6.matchHistory(r26, r9); // tool_6 match
    const r28 = await answerHistory(r26, r27); // model_4 generate~
    res.json({ r26, r27, r28 });
  }),
);

// ---------- Process 6: find a clip in the video ----------
app.post(
  "/api/sessions/:id/locate",
  h(async (req, res) => {
    const r31 = str(req.body.request, "request");
    const r9 = await tool6.loadSession(String(req.params.id));
    const r7 = await requireIndex(r9.videoId);
    const r32 = await locateClip(r31, r7); // model_4 match
    res.json({ r31, r32 });
  }),
);

app.use("/media", express.static(DATA_DIR, { index: false }));
if (process.env.NODE_ENV === "production") {
  const dist = path.resolve("dist");
  app.use(express.static(dist));
  app.get(/^(?!\/api|\/media).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

app.use((err: Error & { status?: number }, _req: Request, res: Response, _next: NextFunction) => {
  console.error(err);
  res.status(err.status ?? 500).json({ error: err.message });
});

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => {
  console.log(`server on http://localhost:${port}`);
  warmUpAsr();
});
