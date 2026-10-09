// [tool_5 execute]: simulated mobile robot platform running a compiled_program.
// Produces robot_motions (poses + gestures) and robot_utterances (speech).
import type { CompiledProgram, CompiledRule, Conditions, Gesture, Instruction, Layout, RobotMotion, RobotUtterance } from "../../shared/types.ts";
import { NEAR_DISTANCE, type Pose } from "./markers.ts";
import { regionAt } from "./projection.ts";

export interface World {
  humanRegion: string | null;
  robotRegion: string | null;
  near: boolean;
}

export interface RuntimeLog {
  t: number;
  kind: "event" | "rule" | "instr" | "state" | "ignored";
  text: string;
}

export interface RuntimeOptions {
  layout: Layout;
  robot: Pose;
  human: Pose;
  speak: (text: string) => Promise<void>;
  onChange?: () => void;
  now?: () => number;
}

const SPEED = 160; // px / s
const APPROACH_GAP = 70;
const RETREAT_GAP = 200;
const GESTURE_MS = 1200;

export function guardHolds(guard: Conditions, w: World): boolean {
  if ("humanRegion" in guard && guard.humanRegion !== w.humanRegion) return false;
  if ("robotRegion" in guard && guard.robotRegion !== w.robotRegion) return false;
  if ("near" in guard && guard.near !== w.near) return false;
  return true;
}

export class RobotRuntime {
  state: string;
  robot: Pose;
  human: Pose;
  gesture: Gesture | null = null;
  speech: string | null = null;
  busy = false;
  near = false;
  motions: RobotMotion[] = [];
  utterances: RobotUtterance[] = [];
  log: RuntimeLog[] = [];
  private execId = 0;
  private target: { get: () => { x: number; y: number } | null; resolve: () => void } | null = null;
  private queue: string[] = [];
  private humanRegion: string | null;
  private readonly t0: number;

  constructor(private program: CompiledProgram, private opts: RuntimeOptions) {
    this.state = program.entry;
    this.robot = { ...opts.robot };
    this.human = { ...opts.human };
    this.humanRegion = regionAt(opts.layout, this.human.x, this.human.y);
    this.near = this.distance() < NEAR_DISTANCE;
    this.t0 = this.now();
  }

  private now() { return this.opts.now ? this.opts.now() : performance.now(); }
  private ts() { return Math.round(this.now() - this.t0); }
  private distance() { return Math.hypot(this.human.x - this.robot.x, this.human.y - this.robot.y); }
  private push(kind: RuntimeLog["kind"], text: string) {
    this.log.push({ t: this.ts(), kind, text });
    this.opts.onChange?.();
  }

  world(): World {
    return { humanRegion: regionAt(this.opts.layout, this.human.x, this.human.y), robotRegion: regionAt(this.opts.layout, this.robot.x, this.robot.y), near: this.near };
  }

  start() {
    this.push("state", `boot → ${this.state}`);
    this.trigger("start");
  }

  stop() {
    this.execId++;
    this.target?.resolve();
    this.target = null;
    this.queue = [];
    this.busy = false;
  }

  /** Called when the tester moves the human figurine; derives enter / approach / leave events. */
  setHuman(p: Pose) {
    this.human = { ...p };
    const r = regionAt(this.opts.layout, p.x, p.y);
    if (r !== this.humanRegion) {
      this.humanRegion = r;
      if (r) this.trigger(`enter:${r}`);
    }
    this.checkNear(true);
  }

  private checkNear(humanMoved: boolean) {
    const d = this.distance();
    if (!this.near && d < NEAR_DISTANCE) {
      this.near = true;
      if (humanMoved) this.trigger("approach");
    } else if (this.near && d > NEAR_DISTANCE * 1.3) {
      this.near = false;
      if (humanMoved) this.trigger("leave");
    }
  }

  /** An event from the human: speech:<category>, gesture:<g>, enter:<region>, approach, leave, start. */
  trigger(key: string) {
    const w = this.world();
    const intr = this.program.interrupts.find((r) => r.match === key && guardHolds(r.guard, w));
    if (intr) {
      this.push("event", `${key} (interrupt)`);
      this.stop();
      void this.run(intr, true);
      return;
    }
    if (this.busy) {
      this.queue.push(key);
      this.push("event", `${key} (queued)`);
      return;
    }
    const rule = (this.program.states[this.state] ?? []).find((r) => r.match === key && guardHolds(r.guard, w));
    if (!rule) {
      if (key !== "start") this.push("ignored", `${key} — no transition from ${this.state}`);
      return;
    }
    this.push("event", key);
    void this.run(rule, false);
  }

  private async run(rule: CompiledRule, isInterrupt: boolean) {
    const id = ++this.execId;
    this.busy = true;
    if (!(isInterrupt && rule.next === "resume")) {
      this.state = rule.next;
      this.push("state", `→ ${this.state}`);
    } else this.push("state", `interrupt, then resume ${this.state}`);
    for (const ins of rule.code) {
      if (id !== this.execId) return;
      this.push("instr", ins.op + ("text" in ins ? ` "${ins.text}"` : "gesture" in ins ? ` ${ins.gesture}` : "region" in ins ? ` ${ins.region}` : ""));
      await this.exec(ins, id);
    }
    if (id !== this.execId) return;
    this.busy = false;
    this.opts.onChange?.();
    const next = this.queue.shift();
    if (next) this.trigger(next);
  }

  private exec(ins: Instruction, id: number): Promise<void> {
    switch (ins.op) {
      case "SAY":
        this.utterances.push({ t: this.ts(), text: ins.text });
        this.speech = ins.text;
        this.opts.onChange?.();
        return this.opts.speak(ins.text).finally(() => {
          if (id === this.execId && this.speech === ins.text) this.speech = null;
        });
      case "GESTURE":
        this.gesture = ins.gesture;
        this.motions.push({ t: this.ts(), ...this.robot, gesture: ins.gesture });
        return new Promise((res) =>
          setTimeout(() => {
            if (this.gesture === ins.gesture) this.gesture = null;
            this.opts.onChange?.();
            res();
          }, GESTURE_MS),
        );
      case "MOVE":
        return this.moveTo(() => ({ x: ins.x, y: ins.y }));
      case "APPROACH":
        return this.moveTo(() => {
          const d = this.distance();
          if (d <= APPROACH_GAP + 4) return null;
          const k = (d - APPROACH_GAP) / d;
          return { x: this.robot.x + (this.human.x - this.robot.x) * k, y: this.robot.y + (this.human.y - this.robot.y) * k };
        });
      case "RETREAT": {
        const d = this.distance() || 1;
        const ux = (this.robot.x - this.human.x) / d, uy = (this.robot.y - this.human.y) / d;
        const goal = { x: clamp(this.human.x + ux * RETREAT_GAP, 20, this.opts.layout.width - 20), y: clamp(this.human.y + uy * RETREAT_GAP, 20, this.opts.layout.height - 20) };
        return this.moveTo(() => goal);
      }
    }
  }

  private moveTo(get: () => { x: number; y: number } | null): Promise<void> {
    return new Promise((resolve) => (this.target = { get, resolve }));
  }

  /** Advances the simulation; call from an animation loop. */
  update(dtMs: number) {
    if (!this.target) return;
    const goal = this.target.get();
    if (!goal) return this.arrive();
    const dx = goal.x - this.robot.x, dy = goal.y - this.robot.y;
    const d = Math.hypot(dx, dy);
    const stepLen = (SPEED * dtMs) / 1000;
    if (d <= Math.max(stepLen, 2)) {
      this.robot.x = goal.x;
      this.robot.y = goal.y;
      this.record();
      return this.arrive();
    }
    this.robot.theta = Math.atan2(dy, dx);
    this.robot.x += (dx / d) * stepLen;
    this.robot.y += (dy / d) * stepLen;
    this.record();
    this.checkNear(false);
  }

  private arrive() {
    const t = this.target;
    this.target = null;
    t?.resolve();
    this.opts.onChange?.();
  }

  private record() {
    const last = this.motions[this.motions.length - 1];
    if (!last || Math.hypot(last.x - this.robot.x, last.y - this.robot.y) > 8) {
      this.motions.push({ t: this.ts(), x: Math.round(this.robot.x), y: Math.round(this.robot.y), theta: Math.round(this.robot.theta * 100) / 100 });
    }
  }
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
