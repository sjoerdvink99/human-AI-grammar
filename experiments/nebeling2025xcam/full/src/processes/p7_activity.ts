import type { App } from '../app';
import type { HotObject, ObjectEvent } from '../types';
import { selectCamera } from './switching';

/** Heat contributed per unit of event magnitude. */
export const HEAT_WEIGHTS: Record<ObjectEvent['type'], number> = {
  move: 0.25,
  collision: 1.2,
  throw: 1.0,
  catch: 1.0,
  sound: 0.8,
};

/**
 * tool_1 assign (pure): object_events → heat_values.
 * Heat decays exponentially (half-life in seconds) and grows with weighted event magnitudes.
 */
export function assignHeat(heat: Map<string, number>, events: ObjectEvent[], dt: number, halfLife = 2, weights = HEAT_WEIGHTS) {
  const decay = Math.pow(0.5, dt / halfLife);
  const next = new Map<string, number>();
  for (const [id, h] of heat) if (h * decay > 0.01) next.set(id, h * decay);
  for (const e of events) next.set(e.objectId, (next.get(e.objectId) ?? 0) + e.magnitude * weights[e.type]);
  return next;
}

/** tool_1 select (pure): heat_values → hot_object, with hysteresis so the target does not flicker. */
export function selectHotObject(heat: Map<string, number>, current: string | null, hysteresis = 1.2): HotObject | null {
  let best: HotObject | null = null;
  for (const [objectId, h] of heat) if (!best || h > best.heat) best = { objectId, heat: h };
  if (!best) return null;
  const cur = current ? heat.get(current) ?? 0 : 0;
  if (current && cur > 0 && best.objectId !== current && best.heat < cur * hysteresis) return { objectId: current, heat: cur };
  return best;
}

/**
 * Process 7 — Activity-based camera targeting.
 *   object_events* → [tool_1 assign] → heat_values* → [tool_1 select] → hot_object
 *   → [tool_1 modify] → cameras_2 → [tool_1 select] → active_camera_1 → [tool_1 translate] → view_7
 */
export class ActivityTargeting {
  enabled = false;
  halfLife = 2;
  /** which cameras are driven by activity */
  cameraIds = ['cam_sports_e', 'cam_sports_w', 'cam_over'];
  /** whether process 7 also selects the active camera for the program output */
  autoCut = true;
  minShot = 2.5;
  heat = new Map<string, number>();
  hotObject: HotObject | null = null;
  /** recent object_events for display */
  recentEvents: ObjectEvent[] = [];
  private lastCut = 0;

  constructor(private app: App) {}

  update(dt: number) {
    const events = this.app.world.drainEvents();
    this.recentEvents = [...events.filter((e) => e.type !== 'move'), ...this.recentEvents].slice(0, 8);
    // heat is always assigned so automatic switching (process 9, "heat" rule) can use it
    this.heat = assignHeat(this.heat, events, dt, this.halfLife);
    if (!this.enabled) {
      this.hotObject = null;
      return;
    }
    const prev = this.hotObject?.objectId ?? null;
    this.hotObject = selectHotObject(this.heat, prev);
    if (!this.hotObject || this.hotObject.objectId === prev) return this.maybeCut();
    const name = this.app.world.objects.get(this.hotObject.objectId)?.info.name;
    this.app.log(7, 'tool_1 select → hot_object', `${name} (${this.hotObject.heat.toFixed(1)})`);
    // [tool_1 modify] → cameras_2
    for (const id of this.cameraIds) this.app.cameras.get(id)?.setTarget(this.hotObject.objectId, 'activity');
    this.app.log(7, 'tool_1 modify → cameras_2', `${this.cameraIds.length} cameras → ${name}`);
    this.maybeCut();
  }

  /** [tool_1 select] → active_camera_1 (closest activity camera to the hot object), then translate → view_7 */
  private maybeCut() {
    if (!this.autoCut || !this.hotObject) return;
    const now = performance.now() / 1000;
    if (now - this.lastCut < this.minShot) return;
    const rigs = this.cameraIds.map((id) => this.app.cameras.get(id)).filter((r) => !!r);
    const p = this.app.world.aimPoint(this.hotObject.objectId);
    if (!p) return;
    const sel = selectCamera('proximity', rigs.map((r) => r.record), { focus: p, heat: this.heat, programId: this.app.views.programId, now });
    if (sel && sel.cameraId !== this.app.views.programId) {
      this.lastCut = now;
      this.app.views.cutTo(sel.cameraId, 'activity');
      this.app.log(7, 'tool_1 select → active_camera_1', `${this.app.cameras.get(sel.cameraId)?.record.name} (${sel.reason})`);
    }
  }
}
