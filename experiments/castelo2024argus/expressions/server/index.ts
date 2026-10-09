import express from "express";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { Perception } from "./perception.ts";
import { Recorder, SessionStore } from "./recorder.ts";
import { filterSessions } from "./sessions.ts";
import { SensorStream, type LiveFrame } from "./simulator.ts";
import { composePanoramas } from "./panorama.ts";
import { composeSpatial, matchGazePoint } from "./spatial.ts";
import { buildTimeline, selectAtTimestamp, videoManifest } from "./temporal.ts";
import { PanoramaModeSchema, SessionFiltersSchema, type PerceptionEntry } from "../shared/types.ts";

const DATA = path.resolve(process.env.DATA_DIR ?? "data");
const PORT = Number(process.env.PORT ?? 3001);

const stream = new SensorStream(path.join(DATA, "live"));
const perception = new Perception(stream);
const store = new SessionStore(path.join(DATA, "sessions"));
const recorder = new Recorder(stream, perception, store);

const app = express();
app.use(express.json({ limit: "1mb" }));

// ------------------------------------------------------------- live (P1, P2)
const clients = new Set<express.Response>();
function broadcast(event: string, data: unknown) {
  const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const c of clients) c.write(msg);
}

function liveStatus() {
  const r = recorder.current;
  return {
    streaming: stream.running,
    perception: perception.enabled,
    taskDescription: perception.taskDescription,
    recording: r ? { id: r.id, name: r.name, frames: r.frames.length, perception: r.perception.length, startedAt: r.startedAt } : null,
  };
}

/** P1 [tool compose]: the live_dashboard payload for one sensor frame. */
function composeDashboard(f: LiveFrame) {
  return { seq: f.seq, t: f.t, url: `/api/live/frame/${f.seq}.png`, gaze: f.gaze.pixel, yaw: f.pose.yaw, recording: liveStatus().recording };
}

stream.on("frame", (f: LiveFrame) => broadcast("frame", composeDashboard(f)));
perception.on("stage", (s) => broadcast("stage", s));
perception.on("entry", (e: PerceptionEntry) => broadcast("perception", e));

app.get("/api/live/events", (req, res) => {
  res.set({ "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
  res.flushHeaders();
  clients.add(res);
  res.write(`event: status\ndata: ${JSON.stringify(liveStatus())}\n\n`);
  for (const e of perception.history.slice(-20)) res.write(`event: perception\ndata: ${JSON.stringify(e)}\n\n`);
  req.on("close", () => clients.delete(res));
});

app.get("/api/live/frame/:seq.png", (req, res) => {
  const f = stream.get(Number(req.params.seq));
  if (!f) return res.status(404).end();
  res.type("png").send(f.png);
});

app.post("/api/live/stream", (req, res) => {
  const { on } = z.object({ on: z.boolean() }).parse(req.body);
  if (on) stream.start();
  else stream.stop();
  broadcast("status", liveStatus());
  res.json(liveStatus());
});

app.post("/api/live/perception", (req, res) => {
  const { on } = z.object({ on: z.boolean() }).parse(req.body);
  perception.setEnabled(on);
  broadcast("status", liveStatus());
  res.json(liveStatus());
});

app.post("/api/live/task", (req, res) => {
  const { taskDescription } = z.object({ taskDescription: z.string().min(1).max(4000) }).parse(req.body);
  perception.taskDescription = taskDescription;
  broadcast("status", liveStatus());
  res.json(liveStatus());
});

// P2: record_start / record_stop -> [tool execute]
app.post("/api/record/start", (req, res) => {
  const { name } = z.object({ name: z.string().max(120).optional() }).parse(req.body ?? {});
  if (!stream.running) stream.start();
  recorder.start(name);
  broadcast("status", liveStatus());
  res.json(liveStatus());
});

app.post("/api/record/stop", (_req, res) => {
  const summary = recorder.stop();
  broadcast("status", liveStatus());
  broadcast("sessions", store.list());
  res.json({ session: summary, status: liveStatus() });
});

// ------------------------------------------------------------- sessions (P3)
app.get("/api/sessions", (_req, res) => res.json(store.list()));

app.post("/api/sessions/filter", (req, res) => {
  const filters = SessionFiltersSchema.parse(req.body ?? {});
  res.json(filterSessions(store.list(), filters));
});

function loadSession(req: express.Request, res: express.Response) {
  const s = store.get(String(req.params.id));
  if (!s) res.status(404).json({ error: "session not found" });
  return s;
}

app.get("/api/sessions/:id", (req, res) => {
  const s = loadSession(req, res);
  if (!s) return;
  // P4 [tool translate]: session -> video + model_timeline
  res.json({ session: { ...s, frames: undefined }, video: videoManifest(s), timeline: buildTimeline(s) });
});

app.delete("/api/sessions/:id", (req, res) => {
  store.remove(String(req.params.id));
  res.json(store.list());
});

app.get("/api/sessions/:id/frames/:i.png", (req, res) => {
  const f = store.framePath(String(req.params.id), Number(req.params.i));
  if (!fs.existsSync(f)) return res.status(404).end();
  res.sendFile(f);
});

// P4 [tool select]: timestamp -> frame + predictions
app.get("/api/sessions/:id/at", (req, res) => {
  const s = loadSession(req, res);
  if (!s) return;
  const sel = selectAtTimestamp(s, Number(req.query.t ?? 0));
  res.json({ ...sel, frameUrl: `/api/sessions/${s.id}/frames/${sel.frameIndex}.png`, gaze: s.frames[sel.frameIndex]?.gaze.pixel });
});

// P5 [tool compose]: session + panorama_mode -> panoramic_mosaics*
app.get("/api/sessions/:id/panoramas", async (req, res) => {
  const s = loadSession(req, res);
  if (!s) return;
  const mode = PanoramaModeSchema.parse(req.query.mode ?? "per_step");
  res.json({ mode, mosaics: await composePanoramas(store, s, mode), frames: s.frames.map((f) => ({ t: f.t, pose: f.pose, gaze: f.gaze.pixel })) });
});

app.get("/api/sessions/:id/panoramas/:mode/:index.png", (req, res) => {
  const mode = PanoramaModeSchema.parse(req.params.mode);
  const f = path.join(store.dir(String(req.params.id)), "panoramas", mode, `${Number(req.params.index)}.png`);
  if (!fs.existsSync(f)) return res.status(404).end();
  res.sendFile(f);
});

// P6 [tool compose] and [tool match]
app.get("/api/sessions/:id/spatial", (req, res) => {
  const s = loadSession(req, res);
  if (!s) return;
  res.json(composeSpatial(store, s));
});

app.get("/api/sessions/:id/match", (req, res) => {
  const s = loadSession(req, res);
  if (!s) return;
  res.json(matchGazePoint(s, Number(req.query.t ?? 0)));
});

// ------------------------------------------------------------- static + errors
const dist = path.resolve("dist");
if (process.env.NODE_ENV === "production" && fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  res.status(err instanceof z.ZodError ? 400 : 500).json({ error: err.message });
});

app.listen(PORT, () => {
  console.log(`System X server on http://localhost:${PORT}`);
  stream.start();
});
