import type { CompiledProgram, CompiledTransition, Point, RobotUtterance } from '../types';

export interface RobotHooks {
  move(region: string, path?: Point[]): Promise<void>;
  gesture(name: string): Promise<void>;
  say(label: string, text: string): Promise<void>;
  onState(state: string, waitingFor: string[]): void;
  onLog(line: string): void;
}

export const WAIT_TIMEOUT_MS = 4000;

/**
 * [tool_5 execute] compiled_program_1 -> robot_motions_1 + robot_utterances_1
 * Interprets the compiled state machine. Robot actions are delegated to hooks
 * (animation on the tabletop, speech synthesis); human events arrive via humanEvent().
 */
export class RobotRuntime {
  state: string;
  running = false;
  readonly motions: Point[][] = [];
  readonly utterances: RobotUtterance[] = [];
  private t0 = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private busy = false;

  constructor(
    private program: CompiledProgram,
    private hooks: RobotHooks,
    private timeoutMs = WAIT_TIMEOUT_MS,
  ) {
    this.state = program.initial;
  }

  waitingFor(): string[] {
    const s = this.program.states[this.state];
    if (!s || s.kind !== 'wait' || this.busy) return [];
    return s.transitions.filter((t) => t.on && t.on !== 'timeout').map((t) => t.on!);
  }

  async start() {
    this.running = true;
    this.t0 = Date.now();
    this.state = this.program.initial;
    this.hooks.onLog(`start in ${this.state}`);
    await this.enter(this.state);
  }

  stop() {
    this.running = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.hooks.onLog('stopped');
  }

  async humanEvent(key: string) {
    if (!this.running || this.busy) return;
    const s = this.program.states[this.state];
    const t = s?.transitions.find((x) => x.on === key);
    if (!t) return;
    if (this.timer) clearTimeout(this.timer);
    this.hooks.onLog(`${this.state}: ${key}`);
    await this.fire(t);
  }

  private async enter(id: string) {
    if (!this.running) return;
    this.state = id;
    const s = this.program.states[id];
    this.hooks.onState(id, this.waitingFor());
    if (!s || s.kind === 'end') {
      this.hooks.onLog(`${id}: end of interaction`);
      this.running = false;
      this.hooks.onState(id, []);
      return;
    }
    if (s.kind === 'act') return this.fire(s.transitions[0]);
    const timeout = s.transitions.find((t) => t.on === 'timeout');
    if (timeout) this.timer = setTimeout(() => void this.fire(timeout), this.timeoutMs);
  }

  private async fire(t: CompiledTransition) {
    if (!this.running) return;
    this.busy = true;
    this.hooks.onState(this.state, []);
    try {
      if (t.do) {
        const d = t.do;
        this.hooks.onLog(`${this.state}: robot.${d.action}(${d.arg})`);
        if (d.action === 'move') {
          if (d.path) this.motions.push(d.path);
          await this.hooks.move(d.arg, d.path);
        } else if (d.action === 'gesture') await this.hooks.gesture(d.arg);
        else {
          const text = d.text || d.arg;
          this.utterances.push({ t: Date.now() - this.t0, label: d.arg, text });
          await this.hooks.say(d.arg, text);
        }
      }
    } finally {
      this.busy = false;
    }
    await this.enter(t.next);
  }
}
