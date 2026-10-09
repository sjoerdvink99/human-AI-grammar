// Process 2: [human specify] record_start -> [tool execute] -> recording
//            [human specify] record_stop  -> [tool execute] -> sessions*
import fs from "node:fs";
import path from "node:path";
import type { Perception } from "./perception.ts";
import type { LiveFrame, SensorStream } from "./simulator.ts";
import type { FrameMeta, PerceptionEntry, SensorFrame, Session, SessionSummary } from "../shared/types.ts";

export interface Recording {
  id: string;
  name: string;
  taskDescription: string;
  startedAt: string;
  startSeq: number;
  startT: number;
  fps: number;
  frames: FrameMeta[];
  depth: SensorFrame["depthPoints"][];
  perception: PerceptionEntry[];
}

export class SessionStore {
  constructor(public root: string) {
    fs.mkdirSync(root, { recursive: true });
  }
  dir(id: string) {
    if (!/^[\w-]+$/.test(id)) throw new Error("bad id");
    return path.join(this.root, id);
  }
  list(): SessionSummary[] {
    return fs
      .readdirSync(this.root)
      .filter((d) => fs.existsSync(path.join(this.root, d, "summary.json")))
      .map((d) => JSON.parse(fs.readFileSync(path.join(this.root, d, "summary.json"), "utf8")) as SessionSummary)
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  }
  get(id: string): Session | null {
    const f = path.join(this.dir(id), "session.json");
    return fs.existsSync(f) ? (JSON.parse(fs.readFileSync(f, "utf8")) as Session) : null;
  }
  depth(id: string): SensorFrame["depthPoints"][] {
    return JSON.parse(fs.readFileSync(path.join(this.dir(id), "depth.json"), "utf8"));
  }
  framePath(id: string, i: number) {
    return path.join(this.dir(id), "frames", `${String(i).padStart(5, "0")}.png`);
  }
  save(session: Session, depth: SensorFrame["depthPoints"][]) {
    const d = this.dir(session.id);
    fs.writeFileSync(path.join(d, "session.json"), JSON.stringify(session));
    fs.writeFileSync(path.join(d, "depth.json"), JSON.stringify(depth));
    fs.writeFileSync(path.join(d, "summary.json"), JSON.stringify(summarize(session)));
  }
  remove(id: string) {
    fs.rmSync(this.dir(id), { recursive: true, force: true });
  }
}

export function summarize(s: Session): SessionSummary {
  const objectLabels = [...new Set(s.perception.flatMap((p) => p.objects.map((o) => o.label)))].sort();
  const actionLabels = [...new Set(s.perception.flatMap((p) => p.actions.map((a) => a.label)))].sort();
  return {
    id: s.id, name: s.name, taskDescription: s.taskDescription, startedAt: s.startedAt, duration: s.duration,
    frameCount: s.frameCount, perceptionCount: s.perception.length, objectLabels, actionLabels,
    maxStepReached: Math.max(0, ...s.perception.map((p) => p.taskState?.currentStep ?? 0)),
    errorCount: s.perception.filter((p) => p.taskState?.status === "error").length,
  };
}

export class Recorder {
  current: Recording | null = null;
  private onFrame = (f: LiveFrame) => this.addFrame(f);
  private onEntry = (e: PerceptionEntry) => this.addEntry(e);
  constructor(private stream: SensorStream, private perception: Perception, private store: SessionStore) {}

  /** [tool execute] on record_start */
  start(name?: string): Recording {
    if (this.current) return this.current;
    const now = new Date();
    const id = now.toISOString().replace(/[:.]/g, "-");
    fs.mkdirSync(path.join(this.store.dir(id), "frames"), { recursive: true });
    const latest = this.stream.latest();
    this.current = {
      id, name: name?.trim() || `Session ${now.toLocaleString()}`, taskDescription: this.perception.taskDescription,
      startedAt: now.toISOString(), startSeq: (latest?.seq ?? -1) + 1, startT: latest ? latest.t + 1 / this.stream.fps : 0,
      fps: this.stream.fps, frames: [], depth: [], perception: [],
    };
    this.stream.on("frame", this.onFrame);
    this.perception.on("entry", this.onEntry);
    return this.current;
  }

  private addFrame(f: LiveFrame) {
    const r = this.current;
    if (!r) return;
    const i = r.frames.length;
    if (i === 0) { r.startSeq = f.seq; r.startT = f.t; }
    fs.writeFileSync(this.store.framePath(r.id, i), f.png);
    r.frames.push({ i, t: round(f.t - r.startT), pose: f.pose, gaze: f.gaze });
    r.depth.push(f.depthPoints);
  }

  private addEntry(e: PerceptionEntry) {
    const r = this.current;
    if (!r || e.frameSeq < r.startSeq) return; // analysed frame predates the recording
    r.perception.push({ ...e, frameSeq: e.frameSeq - r.startSeq, t: round(e.t - r.startT) });
  }

  /** [tool execute] on record_stop: persist the recording as a session */
  stop(): SessionSummary | null {
    const r = this.current;
    if (!r) return null;
    this.stream.off("frame", this.onFrame);
    this.perception.off("entry", this.onEntry);
    this.current = null;
    if (r.frames.length === 0) {
      this.store.remove(r.id);
      return null;
    }
    const session: Session = {
      id: r.id, name: r.name, taskDescription: r.taskDescription, startedAt: r.startedAt,
      duration: round(r.frames[r.frames.length - 1].t + 1 / r.fps), frameCount: r.frames.length, fps: r.fps,
      frames: r.frames, perception: r.perception,
      perceptionCount: 0, objectLabels: [], actionLabels: [], maxStepReached: 0, errorCount: 0,
    };
    Object.assign(session, summarize(session));
    this.store.save(session, r.depth);
    return summarize(session);
  }
}

const round = (x: number) => Math.round(x * 1000) / 1000;
