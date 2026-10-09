import express from "express";
import multer from "multer";
import path from "node:path";
import fs from "node:fs";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { annotationsFromCsv, motionFromRows, motionToCsv, parseCsv } from "./csv.ts";
import { runAssessment, runFeedbackRound, runTraining } from "./pipeline.ts";
import { currentRules, getStore, resetStore, save, UPLOAD_DIR } from "./store.ts";
import { DEMO_PATIENTS, generateTrainingSet, sessionMotions } from "./tools/synthetic.ts";
import { DIMENSIONS, EXERCISES, Exercise, FEATURES, FeatureFeedback, PatientSession, Side, TherapistAssessment, TrainingSession } from "./types.ts";

const app = express();
app.use(express.json({ limit: "20mb" }));
const upload = multer({ dest: UPLOAD_DIR, limits: { fileSize: 300 * 1024 * 1024 } });
app.use("/uploads", express.static(UPLOAD_DIR));

// ---- background jobs for the slow (model) pipelines ----
interface Job { id: string; status: "running" | "done" | "error"; steps: string[]; error?: string; result?: unknown }
const jobs = new Map<string, Job>();
function startJob(fn: (progress: (s: string) => void) => Promise<unknown>): Job {
  const job: Job = { id: crypto.randomUUID(), status: "running", steps: [] };
  jobs.set(job.id, job);
  fn((s) => job.steps.push(s))
    .then((r) => Object.assign(job, { status: "done", result: r }))
    .catch((e: Error) => {
      console.error(e);
      Object.assign(job, { status: "error", error: e.message });
    });
  return job;
}
app.get("/api/jobs/:id", (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job) return res.status(404).json({ error: "Unknown job" });
  res.json(job);
});

type Req = express.Request<Record<string, string>>;
const wrap = (fn: (req: Req, res: express.Response) => unknown) => (req: Req, res: express.Response) => {
  try {
    const out = fn(req, res);
    if (out !== undefined) res.json(out);
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
};

function sessionSummary(s: PatientSession) {
  const a = getStore().assessments[s.id];
  return {
    id: s.id,
    patient: s.patient,
    exercise: s.exercise,
    side: s.affected_motion.side,
    createdAt: s.createdAt,
    hasVideo: !!s.exercise_video.url,
    assessed: !!a,
    rulesVersion: a ? a.rounds[a.rounds.length - 1].rulesVersion : null,
    predictions: a ? a.rounds[a.rounds.length - 1].quality_predictions : null,
    therapistDone: !!a?.therapist_assessment,
  };
}

app.get("/api/state", wrap(() => {
  const s = getStore();
  return {
    exercises: EXERCISES,
    features: FEATURES,
    dimensions: DIMENSIONS,
    training: s.training && {
      source: s.training.source,
      sessions: s.training.training_motions.map((m) => ({ session_id: m.session_id, exercise: m.exercise, side: m.affected_motion.side, frames: m.affected_motion.frames.length })),
      training_annotations: s.training.training_annotations,
      training_features: s.training.training_features,
    },
    assessment_model: s.assessment_model,
    assessment_rules: s.assessment_rules,
    sessions: s.sessions.map(sessionSummary),
  };
}));

// ---- Process 1 inputs ----
app.post("/api/training/demo", wrap((req) => {
  const n = Math.min(80, Math.max(8, Number(req.body?.n) || 30));
  const { sessions, annotations } = generateTrainingSet(n, Number(req.body?.seed) || 42);
  const s = getStore();
  s.training = { source: "demo", training_motions: sessions, training_annotations: annotations, training_features: null };
  s.assessment_model = null;
  save();
  return { ok: true };
}));

app.post("/api/training/upload", upload.fields([{ name: "motions" }, { name: "annotations" }]), wrap((req) => {
  const files = req.files as Record<string, Express.Multer.File[]>;
  if (!files?.motions?.[0] || !files?.annotations?.[0]) throw new Error("Upload both a motions CSV and an annotations CSV");
  const rows = parseCsv(fs.readFileSync(files.motions[0].path, "utf8"));
  const annotations = annotationsFromCsv(fs.readFileSync(files.annotations[0].path, "utf8"));
  const groups = new Map<string, Record<string, Record<string, string>[]>>();
  for (const r of rows) {
    if (!r.session_id || !["affected", "unaffected"].includes(r.arm)) throw new Error("Motion rows need session_id and arm = affected|unaffected");
    const g = groups.get(r.session_id) ?? {};
    (g[r.arm] ??= []).push(r);
    groups.set(r.session_id, g);
  }
  const sessions: TrainingSession[] = [...groups].map(([id, g]) => {
    if (!g.affected || !g.unaffected) throw new Error(`Session ${id} needs both affected and unaffected rows`);
    const side = (g.affected[0].side === "left" ? "left" : "right") as Side;
    const exercise = (g.affected[0].exercise in EXERCISES ? g.affected[0].exercise : "forward_reach") as Exercise;
    return { session_id: id, exercise, affected_motion: motionFromRows(g.affected, side), unaffected_motion: motionFromRows(g.unaffected, side === "left" ? "right" : "left") };
  });
  for (const f of Object.values(files).flat()) fs.rmSync(f.path, { force: true });
  const s = getStore();
  s.training = { source: "upload", training_motions: sessions, training_annotations: annotations, training_features: null };
  s.assessment_model = null;
  save();
  return { ok: true, sessions: sessions.length };
}));

// ---- Process 1 ----
app.post("/api/training/train", wrap(() => startJob((p) => runTraining(p))));

// ---- Process 2 inputs ----
app.post("/api/sessions/demo", wrap(() => {
  const s = getStore();
  for (const p of DEMO_PATIENTS) {
    const id = `demo-${p.patient.split(" ")[1].toLowerCase()}`;
    if (s.sessions.some((x) => x.id === id)) continue;
    s.sessions.push({
      id,
      patient: p.patient,
      exercise: p.exercise,
      createdAt: new Date().toISOString(),
      ...sessionMotions(p.exercise, p.side, p.imp, p.seed),
      exercise_video: { url: null, filename: null },
    });
  }
  save();
  return { ok: true };
}));

app.post("/api/sessions/upload", upload.fields([{ name: "affected" }, { name: "unaffected" }, { name: "video" }]), wrap((req) => {
  const files = req.files as Record<string, Express.Multer.File[]>;
  if (!files?.affected?.[0] || !files?.unaffected?.[0]) throw new Error("Upload the affected and unaffected motion CSVs");
  const side = (req.body.side === "left" ? "left" : "right") as Side;
  const exercise = (req.body.exercise in EXERCISES ? req.body.exercise : "forward_reach") as Exercise;
  const affected_motion = motionFromRows(parseCsv(fs.readFileSync(files.affected[0].path, "utf8")), side);
  const unaffected_motion = motionFromRows(parseCsv(fs.readFileSync(files.unaffected[0].path, "utf8")), side === "left" ? "right" : "left");
  fs.rmSync(files.affected[0].path, { force: true });
  fs.rmSync(files.unaffected[0].path, { force: true });
  const v = files.video?.[0];
  const session: PatientSession = {
    id: crypto.randomUUID().slice(0, 8),
    patient: String(req.body.patient || "Unnamed patient").slice(0, 80),
    exercise,
    createdAt: new Date().toISOString(),
    affected_motion,
    unaffected_motion,
    exercise_video: v ? { url: `/uploads/${v.filename}`, filename: v.originalname } : { url: null, filename: null },
  };
  getStore().sessions.push(session);
  save();
  return sessionSummary(session);
}));

app.post("/api/sessions/:id/video", upload.single("video"), wrap((req) => {
  const s = getStore().sessions.find((x) => x.id === req.params.id);
  if (!s || !req.file) throw new Error("Unknown session or missing file");
  s.exercise_video = { url: `/uploads/${req.file.filename}`, filename: req.file.originalname };
  save();
  return sessionSummary(s);
}));

app.get("/api/sessions/:id", wrap((req) => {
  const st = getStore();
  const s = st.sessions.find((x) => x.id === req.params.id);
  if (!s) throw new Error("Unknown session");
  return { session: s, summary: sessionSummary(s), assessment: st.assessments[s.id] ?? null, currentRulesVersion: currentRules().version };
}));

app.get("/api/sessions/:id/motion/:arm", (req, res) => {
  const s = getStore().sessions.find((x) => x.id === req.params.id);
  if (!s || !["affected", "unaffected"].includes(req.params.arm)) return res.status(404).end();
  res.type("text/csv").send(motionToCsv(req.params.arm === "affected" ? s.affected_motion : s.unaffected_motion));
});

// ---- Process 2 ----
app.post("/api/sessions/:id/assess", wrap((req) => startJob((p) => runAssessment(req.params.id, p))));

// ---- Process 3: [human assign] ----
app.post("/api/sessions/:id/therapist-assessment", wrap((req) => {
  const a = getStore().assessments[req.params.id];
  if (!a) throw new Error("Assess the session first");
  const labels = {} as TherapistAssessment["labels"];
  for (const d of DIMENSIONS) {
    const v = req.body?.labels?.[d];
    labels[d] = v === "normal" || v === "impaired" ? v : null;
  }
  a.therapist_assessment = { labels, notes: String(req.body?.notes ?? "").slice(0, 4000), savedAt: new Date().toISOString() };
  save();
  return a.therapist_assessment;
}));

// ---- Process 4 (tool part) ----
app.post("/api/sessions/:id/feedback", wrap((req) => {
  const fb = req.body as FeatureFeedback;
  if (!FEATURES.includes(fb?.feature) || !DIMENSIONS.includes(fb?.dimension)) throw new Error("Feedback needs a valid feature and dimension");
  return runFeedbackRound(req.params.id, fb);
}));

app.post("/api/reset", wrap(() => {
  resetStore();
  return { ok: true };
}));

// ---- static front end in production ----
const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "web", "dist");
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get("/{*splat}", (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const port = Number(process.env.PORT) || 3001;
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
