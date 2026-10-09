import './style.css';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { App, InteractionMode, LogEntry } from './app';
import { World, OPERATOR_LAYER } from './scene/world';
import { CameraSet } from './camera/cameras';
import { Views } from './render/views';
import { ManualControl } from './processes/p1_manual';
import { GazeAutofocus } from './processes/p2_gaze';
import { Viewfinder } from './processes/p3_viewfinder';
import { VoiceTargeting } from './processes/p4_voice';
import { TrackMotion } from './processes/p5_track';
import { ActiveSpeakerTracking } from './processes/p6_speaker';
import { ActivityTargeting } from './processes/p7_activity';
import { ManualSwitching } from './processes/p8_manualSwitch';
import { AutoSwitcher } from './processes/switching';
import { VideoCapture } from './processes/p10_video';
import { SceneCapture } from './processes/p11_scene3d';
import { MixedReality } from './processes/p12_mixedReality';
import { NetworkedOperators } from './net';
import { XRSupport } from './xr';
import { buildUI } from './ui/panel';

const viewport = document.getElementById('viewport')!;

// operator's view of scene_1
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
renderer.outputColorSpace = THREE.SRGBColorSpace;
viewport.prepend(renderer.domElement);

const operator = new THREE.PerspectiveCamera(60, 1, 0.05, 300);
operator.layers.enable(OPERATOR_LAYER);
operator.position.set(2, 6, 16);

const world = new World();
const cameras = new CameraSet(world);
const views = new Views(world, cameras);

const logEntries: LogEntry[] = [];
const logListeners = new Set<() => void>();

const app: App = {
  world,
  cameras,
  views,
  operator,
  renderer,
  viewport,
  mode: 'navigate',
  setMode(m: InteractionMode) {
    app.mode = m;
    viewport.dataset.mode = m;
    modeListeners.forEach((f) => f(m));
  },
  pointer: null,
  log(process, step, detail = '') {
    logEntries.unshift({ t: performance.now() / 1000, process, step, detail });
    if (logEntries.length > 200) logEntries.pop();
    logListeners.forEach((f) => f());
  },
};
const modeListeners = new Set<(m: InteractionMode) => void>();

// pointer tracking for desktop "gaze" and picking
renderer.domElement.addEventListener('pointermove', (e) => {
  const r = renderer.domElement.getBoundingClientRect();
  app.pointer = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
});
renderer.domElement.addEventListener('pointerleave', () => (app.pointer = null));

// processes
const manual = new ManualControl(app, views.preview);
const gaze = new GazeAutofocus(app);
const viewfinder = new Viewfinder(app);
const voice = new VoiceTargeting(app, viewfinder);
const track = new TrackMotion(app);
const speaker = new ActiveSpeakerTracking(app);
const activity = new ActivityTargeting(app);
const manualSwitch = new ManualSwitching(app);
const autoSwitch = new AutoSwitcher(app, () => {
  // point of interest for the proximity rule
  const id = activity.hotObject?.objectId ?? speaker.activeSpeaker?.participantId ?? cameras.operated.record.targetId ?? gaze.target?.objectId;
  const p = id ? world.aimPoint(id) : null;
  return { focus: p ? { x: p.x, y: p.y, z: p.z } : null, heat: activity.heat };
});
const video = new VideoCapture(app);
const scene3d = new SceneCapture(app);
const mr = new MixedReality(app);
const net = new NetworkedOperators(world);
const xr = new XRSupport(app, manual, viewfinder, voice, track, manualSwitch);
xr.player.add(operator);

// automatic recording triggers (process 10)
track.onRunChange = (running) => video.auto(running);

// desktop navigation of the operator's eye
const orbit = new OrbitControls(operator, renderer.domElement);
orbit.target.set(0, 1, 0);
orbit.enableDamping = true;
orbit.update();
modeListeners.add((m) => {
  orbit.enableRotate = m === 'navigate' || m === 'track' || m === 'calibrate' || m === 'move-camera';
});
// Shift-drag is reserved for the viewfinder frame
renderer.domElement.addEventListener('pointerdown', (e) => {
  orbit.enabled = !(e.shiftKey || app.mode === 'viewfinder') && !manual.isDragging;
}, { capture: true });
manual.gizmo.addEventListener('dragging-changed', (e) => (orbit.enabled = !(e as unknown as { value: boolean }).value));

function resize() {
  const w = viewport.clientWidth, h = viewport.clientHeight;
  renderer.setSize(w, h);
  operator.aspect = w / h;
  operator.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(viewport);
resize();

buildUI({
  app,
  modeListeners,
  logEntries,
  logListeners,
  manual,
  gaze,
  viewfinder,
  voice,
  track,
  speaker,
  activity,
  manualSwitch,
  autoSwitch,
  video,
  scene3d,
  mr,
  net,
});
app.setMode('navigate');
app.log(1, 'ready', 'Cam 1 is operated and on program');

// main loop
const timer = new THREE.Timer();
renderer.setAnimationLoop((time) => {
  timer.update(time);
  const dt = Math.min(0.1, timer.getDelta());
  world.step(dt);
  net.update(renderer.xr.isPresenting ? renderer.xr.getCamera() : operator);
  xr.update(dt);
  manual.update(dt);
  track.update(dt);
  speaker.update();
  activity.update(dt);
  autoSwitch.update();
  manualSwitch.update();
  cameras.update(dt);
  gaze.update(dt);
  scene3d.update(dt);
  // tally lights on gizmos
  for (const r of cameras.list()) {
    const prog = r.record.id === views.programId, op = r.record.id === cameras.operatedId;
    r.setTally(prog && op ? 'both' : prog ? 'program' : op ? 'operated' : 'none');
  }
  views.render();
  if (!renderer.xr.isPresenting) orbit.update();
  renderer.render(world.scene, operator);
});

// handle for debugging from the browser console
Object.assign(window, { systemX: { app, manual, gaze, viewfinder, voice, track, speaker, activity, manualSwitch, autoSwitch, video, scene3d, mr, net } });
