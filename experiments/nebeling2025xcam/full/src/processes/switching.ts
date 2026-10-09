import type { App } from '../app';
import type { CameraSelection, ProducerRules, SwitchMode, VCamera, Vec3 } from '../types';

export interface SwitchContext {
  /** point of interest (hot object, active speaker, or the operated camera's target) */
  focus?: Vec3 | null;
  heat: Map<string, number>;
  programId: string;
  now: number;
}

const dist = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** tool_1 select (pure): choose a camera from `cams` according to a scheduling rule. */
export function selectCamera(mode: SwitchMode, cams: VCamera[], ctx: SwitchContext): CameraSelection | null {
  if (!cams.length) return null;
  switch (mode) {
    case 'round-robin': {
      const i = cams.findIndex((c) => c.id === ctx.programId);
      const next = cams[(i + 1) % cams.length];
      return { cameraId: next.id, reason: 'round-robin' };
    }
    case 'proximity': {
      if (!ctx.focus) return null;
      const best = [...cams].sort((a, b) => dist(a.position, ctx.focus!) - dist(b.position, ctx.focus!))[0];
      return { cameraId: best.id, reason: `closest (${dist(best.position, ctx.focus).toFixed(1)} m)` };
    }
    case 'recent-target': {
      const best = [...cams].filter((c) => c.targetChangedAt > 0).sort((a, b) => b.targetChangedAt - a.targetChangedAt)[0];
      return best ? { cameraId: best.id, reason: 'most recent target change' } : null;
    }
    case 'heat': {
      let best: VCamera | null = null;
      let bestHeat = 0;
      for (const c of cams) {
        const h = c.targetId ? ctx.heat.get(c.targetId) ?? 0 : 0;
        if (h > bestHeat) {
          best = c;
          bestHeat = h;
        }
      }
      return best ? { cameraId: best.id, reason: `target heat ${bestHeat.toFixed(1)}` } : null;
    }
  }
}

/**
 * Process 9 — Automatic multicamera switching.
 *   cameras* + producer_rules → [tool_1 select] → active_camera_2 → [tool_1 translate] → producer_view_2
 */
export class AutoSwitcher {
  /** producer_rules */
  rules: ProducerRules = {
    enabled: false,
    mode: 'round-robin',
    minShot: 3,
    maxShot: 8,
    transition: 'fade',
    fadeDuration: 0.8,
    candidates: [],
  };
  activeCamera: CameraSelection | null = null;
  private shotStart = performance.now() / 1000;

  constructor(private app: App, private context: () => Omit<SwitchContext, 'programId' | 'now'>) {
    this.rules.candidates = app.cameras.list().map((r) => r.record.id);
    app.views.onProgramChange(() => (this.shotStart = performance.now() / 1000));
    app.cameras.onChange(() => {
      for (const r of app.cameras.list()) if (!this.known.has(r.record.id)) {
        this.known.add(r.record.id);
        if (!this.rules.candidates.includes(r.record.id)) this.rules.candidates.push(r.record.id);
      }
    });
  }

  private known = new Set<string>();

  setEnabled(v: boolean) {
    this.rules.enabled = v;
    this.shotStart = performance.now() / 1000;
    this.app.log(9, 'producer_rules', v ? `enabled (${this.rules.mode})` : 'disabled');
  }

  get shotAge() {
    return performance.now() / 1000 - this.shotStart;
  }

  update() {
    const r = this.rules;
    if (!r.enabled) return;
    const age = this.shotAge;
    if (age < r.minShot) return;
    const cams = r.candidates.map((id) => this.app.cameras.get(id)?.record).filter((c): c is VCamera => !!c);
    if (!cams.length) return;
    const ctx: SwitchContext = { ...this.context(), programId: this.app.views.programId, now: performance.now() / 1000 };
    let sel = selectCamera(r.mode, cams, ctx);
    const overdue = age >= r.maxShot;
    if (r.mode === 'round-robin' && !overdue) return;
    if ((!sel || sel.cameraId === ctx.programId) && overdue) {
      // the rule has no better camera, but the shot is too long: cycle to the next candidate
      sel = selectCamera('round-robin', cams, ctx);
      if (sel) sel.reason = 'max shot duration';
    }
    if (!sel || sel.cameraId === ctx.programId) return;
    this.activeCamera = sel;
    this.app.views.cutTo(sel.cameraId, sel.reason, r.transition, r.fadeDuration);
    this.app.log(9, 'tool_1 select → active_camera_2', `${this.app.cameras.get(sel.cameraId)?.record.name} — ${sel.reason}`);
  }
}
