import type { AppContext } from '../context';
import type { CameraRecord } from '../state';
import { cloneCamera } from '../state';
import { smoothCamera, cameraDistance, applyManualControls, ManualControls, ZERO_CONTROLS } from '../camera';
import { el, section, slider, button } from '../ui';

/** Moves the live camera smoothly toward a goal and commits a version once it arrives. */
export class GoalFollower {
  goal: CameraRecord | null = null;
  private pending: string | null = null;
  constructor(private ctx: AppContext, public k = 4) {}
  setGoal(goal: CameraRecord, commitAs?: string) {
    this.goal = cloneCamera(goal);
    if (commitAs) this.pending = commitAs;
  }
  update(dt: number) {
    if (!this.goal) return;
    const next = smoothCamera(this.ctx.camera.live, this.goal, dt, this.k);
    this.ctx.camera.set(next);
    if (this.pending && cameraDistance(next, this.goal) < 0.02) {
      this.ctx.camera.commit(this.pending, this.goal);
      this.pending = null;
    }
  }
  stop() {
    this.goal = null;
    this.pending = null;
  }
}

/** Process 1, [human specify] -> manual_controls_1 (instruction record). */
export class ManualControlPanel {
  controls: ManualControls = { ...ZERO_CONTROLS };
  anchor: CameraRecord;
  el: HTMLElement;
  private recordView = el('pre', { class: 'mono small record' });
  private sliders: Record<keyof ManualControls, ReturnType<typeof slider>>;
  private keyHandler = (e: KeyboardEvent) => this.onKey(e);
  private keyUp = () => this.commitIfChanged();
  private dirty = false;

  constructor(private ctx: AppContext, private processLabel: string) {
    this.anchor = cloneCamera(ctx.camera.live);
    this.controls.fov = Math.round(this.anchor.fov);
    const mk = (k: keyof ManualControls, label: string, min: number, max: number, step: number, unit: string) =>
      slider(label, min, max, step, this.controls[k], (v) => this.setControl(k, v), () => this.commit(), unit);
    this.sliders = {
      pan: mk('pan', 'Pan', -180, 180, 1, '°'),
      tilt: mk('tilt', 'Tilt', -80, 80, 1, '°'),
      roll: mk('roll', 'Roll', -45, 45, 1, '°'),
      dolly: mk('dolly', 'Dolly', -12, 12, 0.1, ' m'),
      truck: mk('truck', 'Truck', -12, 12, 0.1, ' m'),
      pedestal: mk('pedestal', 'Pedestal', -2, 6, 0.1, ' m'),
      fov: mk('fov', 'Zoom (fov)', 8, 100, 1, '°'),
    };
    this.el = section(
      'Manual controls',
      el('p', { class: 'muted small' }, 'Offsets from the anchored camera. Keys: W/S dolly · A/D truck · R/F pedestal · ←/→ pan · ↑/↓ tilt · Z/X zoom · Q/E roll.'),
      ...Object.values(this.sliders).map((s) => s.row),
      el('div', { class: 'row' }, button('Re-anchor here', () => this.reanchor()), button('Reset camera_1', () => this.resetInitial())),
      el('details', {}, el('summary', {}, 'manual_controls record'), this.recordView),
    );
    this.showRecord();
  }

  mount() {
    // pick up whatever camera version is current (another process may have changed it)
    this.reanchor();
    window.addEventListener('keydown', this.keyHandler);
    window.addEventListener('keyup', this.keyUp);
  }
  unmount() {
    window.removeEventListener('keydown', this.keyHandler);
    window.removeEventListener('keyup', this.keyUp);
  }

  private setControl(k: keyof ManualControls, v: number) {
    this.controls[k] = v;
    this.dirty = true;
    // [tool_1 modify]: camera_1 + manual_controls_1 -> camera_2
    this.ctx.camera.set(applyManualControls(this.anchor, this.controls));
    this.showRecord();
  }
  private commit() {
    this.ctx.camera.commit(this.processLabel);
    this.dirty = false;
  }
  private commitIfChanged() {
    if (this.dirty) this.commit();
  }
  private reanchor() {
    this.anchor = cloneCamera(this.ctx.camera.live);
    this.controls = { ...ZERO_CONTROLS, fov: Math.round(this.anchor.fov) };
    for (const [k, s] of Object.entries(this.sliders)) s.set(this.controls[k as keyof ManualControls]);
    this.showRecord();
  }
  private resetInitial() {
    this.ctx.camera.revert(1);
    this.reanchor();
  }
  private showRecord() {
    this.recordView.textContent = JSON.stringify(this.controls, null, 1);
  }
  private onKey(e: KeyboardEvent) {
    if ((e.target as HTMLElement)?.tagName === 'INPUT' && (e.target as HTMLInputElement).type === 'text') return;
    if ((e.target as HTMLElement)?.tagName === 'TEXTAREA') return;
    const map: Record<string, [keyof ManualControls, number]> = {
      w: ['dolly', 0.2], s: ['dolly', -0.2], a: ['truck', -0.2], d: ['truck', 0.2], r: ['pedestal', 0.1], f: ['pedestal', -0.1],
      arrowleft: ['pan', 2], arrowright: ['pan', -2], arrowup: ['tilt', 2], arrowdown: ['tilt', -2], z: ['fov', -2], x: ['fov', 2], q: ['roll', -2], e: ['roll', 2],
    };
    const m = map[e.key.toLowerCase()];
    if (!m) return;
    e.preventDefault();
    const [k, d] = m;
    const s = this.sliders[k];
    const v = Math.min(Number(s.input.max), Math.max(Number(s.input.min), this.controls[k] + d));
    s.set(Math.round(v * 10) / 10);
    this.setControl(k, Math.round(v * 10) / 10);
  }
}
