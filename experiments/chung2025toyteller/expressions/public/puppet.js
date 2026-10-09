// Direct-manipulation motion editor.
// Used for [human generate] user_motion (processes 3, 7: perform with a puppet) and
// [human modify] scene_motion (process 9: edit keyframes of the composed scene).
import { jointPositions, neutralPose, samplePose, POSE_FIELDS } from './shared/motion.js';
import { drawScene, drawStage, drawFigure, makeView } from './viewer.js';

const clamp = (v, [lo, hi]) => Math.min(hi, Math.max(lo, v));
const r1 = (v) => Math.round(v * 10) / 10;
const DEG = 180 / Math.PI;
const HANDLES = ['pelvis', 'neck', 'head', 'lElbow', 'lHand', 'rElbow', 'rHand', 'lKnee', 'lFoot', 'rKnee', 'rFoot'];

export class MotionEditor {
  constructor(canvas, controls, { onChange = () => {} } = {}) {
    this.canvas = canvas; this.ctx = canvas.getContext('2d'); this.view = makeView(canvas);
    this.controls = controls; this.onChange = onChange;
    this.scene = { duration: 3, tracks: { P: { keyframes: [] } } };
    this.editable = ['P']; this.activeId = 'P'; this.t = 0; this.cast = {};
    this.drag = null; this.recording = null; this.playing = null; this.hover = null;
    canvas.addEventListener('pointerdown', (e) => this.down(e));
    canvas.addEventListener('pointermove', (e) => this.move(e));
    window.addEventListener('pointerup', () => this.up());
    window.addEventListener('keydown', (e) => {
      if (!this.canvas.isConnected || e.target.closest('input,textarea')) return;
      if (e.key === 'f') this.flip();
    });
  }

  /** Load a scene ({duration, tracks}) for editing. */
  load(scene, { editable, cast = {}, ghost = null } = {}) {
    this.stopAll();
    this.scene = structuredClone(scene);
    for (const tr of Object.values(this.scene.tracks)) tr.keyframes ??= [];
    this.editable = editable || Object.keys(this.scene.tracks);
    this.activeId = this.editable[0];
    this.cast = cast; this.ghost = ghost; this.t = 0;
    this.renderControls(); this.draw();
  }

  newPerformance(duration = 3, cast = {}) {
    this.load({ duration, tracks: { P: { keyframes: [{ t: 0, ...neutralPose(-0.8, 1) }] } } }, { editable: ['P'], cast });
  }

  get track() { return this.scene.tracks[this.activeId]; }

  workingPose(id = this.activeId) {
    const tr = this.scene.tracks[id];
    if (id === this.activeId && this.recording) return this.recording.pose;
    return tr.keyframes.length ? samplePose(tr, this.t) : neutralPose(-0.8, 1);
  }

  /** Returns the edited scene with durations set; caller validates. */
  getScene() {
    const s = structuredClone(this.scene);
    for (const tr of Object.values(s.tracks)) tr.duration = s.duration;
    return s;
  }
  getTrack(id = this.activeId) { return this.getScene().tracks[id]; }

  upsert(pose, t = this.t) {
    const kfs = this.track.keyframes;
    const tt = Math.round(t * 20) / 20;
    const i = kfs.findIndex((k) => Math.abs(k.t - tt) < 0.026);
    const kf = { ...pose, t: tt };
    if (i >= 0) kfs[i] = kf; else { kfs.push(kf); kfs.sort((a, b) => a.t - b.t); }
    if (tt > this.scene.duration) this.scene.duration = tt;
  }

  // ---- pointer interaction: drag a joint to rotate its limb, drag the pelvis to move ----
  pt(e) { const b = this.canvas.getBoundingClientRect(); return [(e.clientX - b.left) * (this.canvas.width / b.width), (e.clientY - b.top) * (this.canvas.height / b.height)]; }
  nearest(sp) {
    const j = jointPositions(this.workingPose());
    let best = null, bd = 16;
    for (const h of HANDLES) {
      const [x, y] = this.view.toScreen(j[h]);
      const d = Math.hypot(x - sp[0], y - sp[1]);
      if (d < bd) { bd = d; best = h; }
    }
    return best;
  }
  down(e) {
    if (this.playing) return;
    const h = this.nearest(this.pt(e));
    if (!h) return;
    this.drag = h; this.canvas.setPointerCapture(e.pointerId);
  }
  move(e) {
    const sp = this.pt(e);
    if (!this.drag) { const h = this.nearest(sp); if (h !== this.hover) { this.hover = h; this.canvas.style.cursor = h ? 'grab' : 'default'; this.draw(); } return; }
    const p = { ...this.workingPose() };
    applyDrag(p, this.drag, this.view.toWorld(sp));
    if (this.recording) this.recording.pose = p; else this.upsert(p);
    this.draw(); this.renderTimeline();
  }
  up() { if (this.drag) { this.drag = null; if (!this.recording) this.changed(); } }

  flip() { const p = { ...this.workingPose(), facing: -this.workingPose().facing }; if (this.recording) this.recording.pose = p; else { this.upsert(p); this.changed(); } this.draw(); }
  reset() { const p = { ...neutralPose(this.workingPose().x, this.workingPose().facing) }; this.upsert(p); this.changed(); this.draw(); }
  deleteKey() {
    const kfs = this.track.keyframes, i = kfs.findIndex((k) => Math.abs(k.t - this.t) < 0.026);
    if (i >= 0) { kfs.splice(i, 1); this.changed(); this.draw(); }
  }
  clearTrack() { this.track.keyframes = [{ t: 0, ...this.workingPose() }]; this.t = 0; this.changed(); this.draw(); }

  // ---- real-time recording: the clock runs and the dragged pose is captured 5x per second ----
  toggleRecord() {
    if (this.recording) return this.stopRecord();
    this.stopPlay();
    const start = this.t;
    this.track.keyframes = this.track.keyframes.filter((k) => k.t < start);
    const pose = this.track.keyframes.length ? samplePose(this.track, start) : neutralPose(-0.8, 1);
    const t0 = performance.now();
    this.recording = { pose, last: -1 };
    const tick = () => {
      if (!this.recording) return;
      this.t = Math.min(10, start + (performance.now() - t0) / 1000);
      const slot = Math.floor((this.t - start) / 0.2);
      if (slot !== this.recording.last) { this.recording.last = slot; this.upsert(this.recording.pose, this.t); }
      if (this.t > this.scene.duration) this.scene.duration = Math.round(this.t * 20) / 20;
      this.draw(); this.renderTimeline();
      if (this.t >= 10) return this.stopRecord();
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    this.renderControls();
  }
  stopRecord() {
    if (!this.recording) return;
    this.upsert(this.recording.pose, this.t);
    this.scene.duration = Math.max(0.5, Math.round(this.t * 20) / 20);
    this.recording = null; this.renderControls(); this.changed(); this.draw();
  }

  togglePlay() {
    if (this.playing) return this.stopPlay();
    const t0 = performance.now() - this.t * 1000;
    this.playing = true;
    const tick = () => {
      if (!this.playing) return;
      this.t = (performance.now() - t0) / 1000;
      if (this.t >= this.scene.duration) { this.t = this.scene.duration; this.playing = false; this.renderControls(); }
      this.draw(); this.renderTimeline();
      if (this.playing) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    this.renderControls();
  }
  stopPlay() { this.playing = false; this.renderControls?.(); }
  stopAll() { this.recording = null; this.playing = false; }

  changed() { this.renderTimeline(); this.onChange(this.getScene()); }

  draw() {
    const { ctx, view } = this;
    drawStage(ctx, view);
    if (this.ghost) drawScene(ctx, view, this.ghost, this.t, this.cast, { alpha: Object.fromEntries(Object.keys(this.ghost.tracks).map((k) => [k, 0.25])), labels: false, clear: false });
    for (const id of Object.keys(this.scene.tracks)) {
      const tr = this.scene.tracks[id];
      if (!tr.keyframes.length && id !== this.activeId) continue;
      const c = this.cast[id] || { color: '#6b6b6b', label: id };
      const active = id === this.activeId;
      const j = drawFigure(ctx, view, this.workingPose(id), { ...c, alpha: active ? 1 : 0.45 });
      if (active && !this.playing) {
        for (const h of HANDLES) {
          const [x, y] = view.toScreen(j[h]);
          ctx.beginPath(); ctx.arc(x, y, h === this.hover || h === this.drag ? 7 : 5, 0, Math.PI * 2);
          ctx.fillStyle = h === 'pelvis' ? '#2b6' : '#fff'; ctx.strokeStyle = '#222'; ctx.lineWidth = 1.5; ctx.fill(); ctx.stroke();
        }
      }
    }
    if (this.recording) { ctx.fillStyle = '#d22'; ctx.beginPath(); ctx.arc(20, 20, 7, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#d22'; ctx.font = 'bold 13px system-ui'; ctx.fillText(`REC ${this.t.toFixed(1)}s`, 34, 25); }
  }

  // ---- controls ----
  renderControls() {
    const c = this.controls;
    c.innerHTML = '';
    const btn = (label, fn, title = '', cls = '') => { const b = document.createElement('button'); b.textContent = label; b.title = title; b.className = cls; b.onclick = fn; c.append(b); return b; };
    if (this.editable.length > 1) {
      for (const id of this.editable) btn(this.cast[id]?.label || id, () => { this.activeId = id; this.renderControls(); this.draw(); }, 'Edit this character', id === this.activeId ? 'on' : '');
      c.append(sep());
    }
    btn(this.playing ? '❚❚ Pause' : '▶ Preview', () => this.togglePlay());
    btn(this.recording ? '■ Stop' : '● Record', () => this.toggleRecord(), 'Record in real time: the clock runs while you drag the puppet', this.recording ? 'rec' : '');
    btn('Flip (f)', () => this.flip(), 'Turn the character around');
    btn('Reset pose', () => this.reset());
    btn('Delete key', () => this.deleteKey(), 'Delete the keyframe at the current time');
    btn('Clear', () => this.clearTrack(), 'Keep only the current pose at t=0');
    const dur = document.createElement('label');
    dur.innerHTML = ` duration <input type="number" min="0.5" max="10" step="0.5" value="${this.scene.duration}" style="width:4em">s`;
    dur.querySelector('input').onchange = (e) => { this.scene.duration = clamp(Number(e.target.value) || 3, [0.5, 10]); this.renderTimeline(); this.changed(); };
    c.append(dur);
    const tl = document.createElement('div'); tl.className = 'timeline'; c.append(tl); this.timelineEl = tl;
    tl.onpointerdown = (e) => {
      const setT = (ev) => { const b = tl.getBoundingClientRect(); this.t = clamp(((ev.clientX - b.left) / b.width) * this.scene.duration, [0, this.scene.duration]); this.t = Math.round(this.t * 20) / 20; this.draw(); this.renderTimeline(); };
      setT(e); tl.setPointerCapture(e.pointerId); tl.onpointermove = setT; tl.onpointerup = () => (tl.onpointermove = null);
    };
    this.renderTimeline();
  }
  renderTimeline() {
    const tl = this.timelineEl; if (!tl) return;
    const d = this.scene.duration || 1;
    tl.innerHTML = this.track.keyframes.map((k) => `<span class="kf" style="left:${(k.t / d) * 100}%"></span>`).join('') +
      `<span class="cursor" style="left:${(this.t / d) * 100}%"></span><span class="tlabel">t = ${this.t.toFixed(2)} s · ${this.track.keyframes.length} keyframes</span>`;
  }
}

const sep = () => Object.assign(document.createElement('span'), { className: 'sep' });

/** Set pose angles so the dragged joint follows the pointer (one joint at a time, parent fixed). */
function applyDrag(p, handle, w) {
  const f = p.facing < 0 ? -1 : 1;
  const j = jointPositions(p);
  const fromDown = (o) => DEG * Math.atan2((w[0] - o[0]) * f, -(w[1] - o[1]));
  const fromUp = (o) => DEG * Math.atan2((w[0] - o[0]) * f, w[1] - o[1]);
  const set = (k, v) => (p[k] = r1(clamp(v, POSE_FIELDS[k])));
  const wrap = (a) => ((a + 540) % 360) - 180;
  switch (handle) {
    case 'pelvis': {
      p.x = Math.round(clamp(w[0], POSE_FIELDS.x) * 100) / 100;
      const standing = j.pelvis[1] - p.y;
      p.y = Math.round(clamp(w[1] - standing, POSE_FIELDS.y) * 100) / 100;
      break;
    }
    case 'neck': set('torso', fromUp(j.pelvis)); break;
    case 'head': set('head', fromUp(j.neck) - p.torso * 0.3); break;
    case 'lElbow': case 'rElbow': { let a = fromDown(j.shoulder); if (a < -90) a += 360; set(handle[0] + 'Shoulder', a); break; }
    case 'lHand': case 'rHand': { const s = handle[0]; set(s + 'Elbow', wrap(fromDown(j[s + 'Elbow']) - p[s + 'Shoulder'])); break; }
    case 'lKnee': case 'rKnee': set(handle[0] + 'Hip', fromDown(j.pelvis)); break;
    case 'lFoot': case 'rFoot': { const s = handle[0]; set(s + 'Knee', wrap(p[s + 'Hip'] - fromDown(j[s + 'Knee']))); break; }
  }
}
