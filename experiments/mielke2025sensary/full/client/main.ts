// tool_1 — AR visualisation and hand-tracking application. Wires processes 1, 3, 4, 5 and the
// client half of process 6 to the robot controller / PC (server) over a WebSocket.
import { ArScene } from './scene';
import { HandTracker } from './handTracking';
import { applyHandMotion } from './dummyProbe';
import { toRobotCommand } from './commandMapper';
import { BarFeedback } from './barFeedback';
import { ArrowFeedback } from './arrowFeedback';
import { DriveSignal } from './driveSignal';
import { Wristband } from './wristband';
import { ForceChart } from './forceChart';
import { UltrasoundView } from './ultrasoundView';
import { computeAnchor } from '../shared/anchor';
import { clampToWorkspace } from '../server/robotController';
import type { ClientMessage, ControlMode, FeedbackConfig, Placement, Pose, StateMessage, VisualAnchor } from '../shared/types';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

type VisualMode = 'off' | 'bar' | 'arrow';
const ui = {
  visual: 'bar' as VisualMode,
  placement: 'screen' as Placement,
};

// ---------- connection to robot controller (tool_3) and PC bridge (tool_2) ----------
let ws: WebSocket | null = null;
let state: StateMessage | null = null;
let pendingConfig: Partial<FeedbackConfig> = {};

function send(msg: ClientMessage) {
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}
function sendConfig(c: Partial<FeedbackConfig>) {
  pendingConfig = { ...pendingConfig, ...c };
  send({ type: 'config', config: c });
}
function connect() {
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws.onopen = () => {
    $('conn').textContent = 'robot connected'; $('conn').className = 'conn on';
    send({ type: 'config', config: { ...readConfig(), ...pendingConfig } });
  };
  ws.onclose = () => {
    $('conn').textContent = 'offline'; $('conn').className = 'conn off';
    setTimeout(connect, 1000);
  };
  ws.onmessage = (ev) => onState(JSON.parse(ev.data));
}

// ---------- components ----------
const usCanvas = $<HTMLCanvasElement>('us-canvas');
const ar = new ArScene($('scene'), usCanvas);
const us = new UltrasoundView(usCanvas, () => { ar.usTexture.needsUpdate = true; });
const hand = new HandTracker(ar.renderer.domElement, ar.camera);
const bar = new BarFeedback(ar.scene);
const arrow = new ArrowFeedback(ar.scene);
const drive = new DriveSignal();
const wrist = new Wristband($('wristband'), $('wrist-text'));
const chart = new ForceChart($<HTMLCanvasElement>('force-chart'), $('chart-tip'));
drive.onPulse = (ms) => wrist.pulse(ms); // process 6: drive_signal_1 → [tool_4 execute] → wrist_vibration_1

let dummy: Pose | null = null; // dummy_probe_pose_1
let seq = 0;
let lastSent = 0;
let anchor: VisualAnchor | undefined; // visual_anchor_1
let lastStopCount = -1;
let alertUntil = 0;

function readConfig(): FeedbackConfig {
  return {
    target_force: Number($<HTMLInputElement>('in-target').value),
    max_force: Number($<HTMLInputElement>('in-max').value),
    vibrotactile_enabled: $<HTMLInputElement>('in-vibro').checked,
  };
}

function onState(s: StateMessage) {
  state = s;
  if (!dummy) dummy = structuredClone(s.robot_pose);
  // process 7 aftermath: tool_1 re-synchronises the dummy probe with the retracted robot
  if (s.robot_status === 'retracting' || s.robot_status === 'stopped') dummy = structuredClone(s.robot_pose);
  if (lastStopCount >= 0 && s.stop_count > lastStopCount) {
    const el = $('alert');
    el.textContent = `Force limit exceeded (> ${s.max_force.toFixed(0)} N): interaction stopped and probe retracted 10 mm. Press a pedal to resume.`;
    el.classList.remove('hidden');
    alertUntil = Infinity;
  }
  if (alertUntil === Infinity && (s.robot_status === 'moving' || s.robot_status === 'ready') && s.stop_count === lastStopCount) {
    alertUntil = performance.now() + 2500;
  }
  lastStopCount = s.stop_count;
  chart.push({ t: s.t, f1: s.force_1, f2: s.force_2, target: s.target_force, max: s.max_force });
  drive.setPattern(s.vibrotactile_enabled ? s.vibration_pattern : null);
  wrist.describe(s.vibration_pattern, s.vibrotactile_enabled);
}

// ---------- UI controls ----------
$('in-target').addEventListener('input', (e) => {
  const val = Number((e.target as HTMLInputElement).value);
  $('out-target').textContent = `${val.toFixed(1)} N`;
  sendConfig({ target_force: val });
});
$('in-max').addEventListener('change', (e) => {
  const el = e.target as HTMLInputElement;
  const val = Math.min(60, Math.max(5, Number(el.value) || 30));
  el.value = String(val);
  sendConfig({ max_force: val });
});
$('in-vibro').addEventListener('change', (e) => sendConfig({ vibrotactile_enabled: (e.target as HTMLInputElement).checked }));
$('in-audible').addEventListener('change', (e) => drive.setAudible((e.target as HTMLInputElement).checked));
$('in-placement').addEventListener('change', (e) => { ui.placement = (e.target as HTMLSelectElement).value as Placement; });
$('btn-audio').addEventListener('click', async () => {
  await drive.enableAudio();
  $('btn-audio').textContent = drive.audioEnabled ? 'Audio output enabled' : 'Audio blocked by browser';
});
document.querySelectorAll<HTMLButtonElement>('#seg-visual button').forEach((b) =>
  b.addEventListener('click', () => {
    ui.visual = b.dataset.v as VisualMode;
    document.querySelectorAll('#seg-visual button').forEach((x) => x.classList.toggle('on', x === b));
  }),
);
$('pedal-translate').addEventListener('click', () => hand.toggleLatch('translate'));
$('pedal-rotate').addEventListener('click', () => hand.toggleLatch('rotate'));
hand.onModeChange = (m: ControlMode) => {
  $('pedal-translate').classList.toggle('down', m === 'translate');
  $('pedal-rotate').classList.toggle('down', m === 'rotate');
  const hud = $('hud-mode');
  hud.textContent = m === 'idle' ? 'Pedals released — hand not coupled' : m === 'translate' ? 'Translate pedal — hand moves the probe' : 'Rotate pedal — hand tilts / twists the probe';
  hud.classList.toggle('active', m !== 'idle');
};

// ---------- frame loop ----------
let prev = performance.now();
let lastReps = 0;
function frame(now: number) {
  const dt = Math.min((now - prev) / 1000, 0.1);
  prev = now;
  const mode = hand.controlMode;
  const motion = hand.take(dt); // process 1: [human specify] → hand_motion_1 + control_mode_1

  if (state && dummy) {
    const locked = state.robot_status === 'retracting';
    if (!locked) {
      // process 1: [tool_1 translate] → dummy_probe_pose_1
      const next = applyHandMotion(dummy, motion, mode);
      dummy = { position: clampToWorkspace(next.position), orientation: next.orientation };
      // process 1: [tool_1 translate] → robot_command_1 (sent at ≤ 30 Hz while a pedal is pressed)
      if (mode !== 'idle' && now - lastSent > 33) {
        send({ type: 'robot_command', command: toRobotCommand(dummy, ++seq) });
        lastSent = now;
      }
    }
    ar.setRobotPose(state.robot_pose, state.in_contact);
    ar.setDummyPose(dummy, mode !== 'idle' || state.robot_status === 'moving');
    us.update(state.robot_pose, state.in_contact ? Math.max(state.force_2, 0.1) : 0, now);

    // process 3: [tool_1 translate] → visual_anchor_1 (only when visual feedback is enabled)
    if (ui.visual !== 'off') {
      const markers = ui.placement === 'screen' ? ar.detectScreenMarkers() : null;
      anchor = computeAnchor(state.robot_pose, markers, ar.headPose(), ui.placement, anchor);
    }
    // process 4 / process 5
    bar.group.visible = ui.visual === 'bar' && !!anchor;
    arrow.group.visible = ui.visual === 'arrow' && !!anchor;
    if (anchor && ui.visual === 'bar') bar.update(state.force_2, state.force_deviation, state.target_force, state.max_force, anchor);
    if (anchor && ui.visual === 'arrow') arrow.update(state.force_deviation, state.robot_pose, anchor);

    updatePanel(state);
  }
  if (alertUntil !== Infinity && now > alertUntil) $('alert').classList.add('hidden');
  chart.draw();
  ar.render();

  if (now - lastReps > 200 && ($('reps') as HTMLDetailsElement).open && state) {
    lastReps = now;
    $('reps-pre').textContent = JSON.stringify({
      robot_pose: round(state.robot_pose),
      joint_torques: round(state.joint_torques),
      hand_motion: round(motion),
      control_mode: mode,
      dummy_probe_pose: round(dummy),
      force_1: round(state.force_1), force_2: round(state.force_2), force_deviation: round(state.force_deviation),
      target_force: state.target_force, max_force: state.max_force,
      force_limit_check: state.force_limit_check, robot_status: state.robot_status,
      placement: ui.placement, visual_anchor: round(anchor),
      vibration_pattern: state.vibration_pattern,
      drive_signal: { carrierHz: drive.audible ? 200 : 19000, audioOutput: drive.audioEnabled },
      wrist_vibration: { pulsesDelivered: wrist.pulses },
    }, null, 1);
  }
  requestAnimationFrame(frame);
}

function round<T>(x: T): T {
  return JSON.parse(JSON.stringify(x ?? null, (_k, val) => (typeof val === 'number' ? Math.round(val * 1000) / 1000 : val)));
}

function updatePanel(s: StateMessage) {
  $('v-force2').textContent = `${s.force_2.toFixed(1)} N`;
  const dev = s.force_deviation;
  $('v-dev').textContent = `${dev >= 0 ? '+' : '−'}${Math.abs(dev).toFixed(1)} N`;
  $('v-force1').textContent = `${s.force_1.toFixed(1)} N`;
  $('v-limit').textContent = `${s.max_force.toFixed(0)} N · ${s.force_limit_check === 'ok' ? 'ok' : 'EXCEEDED'}`;
  const p = s.robot_pose.position;
  $('us-meta').textContent = s.in_contact ? `in contact · x ${p.x.toFixed(0)} y ${p.y.toFixed(0)} mm` : 'no skin contact';
  const statusText: Record<string, string> = {
    ready: 'Robot ready', moving: 'Robot moving', retracting: 'Protective stop — retracting', stopped: 'Protective stop — press a pedal to resume',
  };
  $('hud-status').textContent = `${statusText[s.robot_status]} · placement: ${ui.placement}${anchor && !anchor.tracked ? ' (markers not visible)' : ''}`;
}

connect();
requestAnimationFrame(frame);
