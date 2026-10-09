import * as THREE from 'three';
import type { App, InteractionMode, LogEntry } from '../app';
import { PROCESS_NAMES } from '../app';
import type { ManualControl } from '../processes/p1_manual';
import type { GazeAutofocus } from '../processes/p2_gaze';
import type { Viewfinder } from '../processes/p3_viewfinder';
import type { VoiceTargeting } from '../processes/p4_voice';
import type { TrackMotion } from '../processes/p5_track';
import type { ActiveSpeakerTracking } from '../processes/p6_speaker';
import type { ActivityTargeting } from '../processes/p7_activity';
import type { ManualSwitching } from '../processes/p8_manualSwitch';
import type { AutoSwitcher } from '../processes/switching';
import type { VideoCapture } from '../processes/p10_video';
import type { SceneCapture } from '../processes/p11_scene3d';
import type { MixedReality } from '../processes/p12_mixedReality';
import type { NetworkedOperators } from '../net';
import type { SwitchMode } from '../types';
import { bar, checkbox, h, section, select, slider } from './dom';

interface Deps {
  app: App;
  modeListeners: Set<(m: InteractionMode) => void>;
  logEntries: LogEntry[];
  logListeners: Set<() => void>;
  manual: ManualControl;
  gaze: GazeAutofocus;
  viewfinder: Viewfinder;
  voice: VoiceTargeting;
  track: TrackMotion;
  speaker: ActiveSpeakerTracking;
  activity: ActivityTargeting;
  manualSwitch: ManualSwitching;
  autoSwitch: AutoSwitcher;
  video: VideoCapture;
  scene3d: SceneCapture;
  mr: MixedReality;
  net: NetworkedOperators;
}

const MODES: [InteractionMode, string, string][] = [
  ['navigate', 'Navigate', 'Orbit the scene · click a camera to put it on Program · hover = gaze · Shift-drag = viewfinder frame'],
  ['move-camera', 'Move camera', 'Drag the gizmo to move the operated camera (G = move, R = rotate)'],
  ['viewfinder', 'Frame', 'Drag a frame around objects: the operated camera frames them'],
  ['track', 'Draw track', 'Click surfaces to add track points (placed above the surface)'],
  ['calibrate', 'Calibrate MR', 'Click the scene point that matches the active calibration pair'],
];

export function buildUI(d: Deps) {
  const { app } = d;
  const refreshers: (() => void)[] = [];
  const add = <T extends HTMLElement>([el, r]: [T, () => void]) => {
    refreshers.push(r);
    return el;
  };
  const live = (fn: (el: HTMLElement) => void, tag: 'div' | 'span' = 'div', cls = '') => {
    const el = h(tag, { class: cls });
    refreshers.push(() => fn(el));
    fn(el);
    return el;
  };
  /** Rebuild children only when key() changes, so buttons are not replaced mid-click. */
  const swap = (key: () => string, build: () => Node | string, tag: 'div' | 'span' = 'span', cls = '') => {
    const el = h(tag, { class: cls });
    let last: string | null = null;
    const r = () => {
      const k = key();
      if (k === last) return;
      last = k;
      el.replaceChildren(build());
    };
    refreshers.push(r);
    r();
    return el;
  };
  const camName = (id: string | null | undefined) => (id ? app.cameras.get(id)?.record.name ?? id : '—');
  const objName = (id: string | null | undefined) => (id ? app.world.objects.get(id)?.info.name ?? id : '—');
  const camOptions = () => app.cameras.list().map((r) => [r.record.id, r.record.name] as [string, string]);

  // ---------------------------------------------------------------- toolbar
  const toolbar = document.getElementById('toolbar')!;
  const hint = document.getElementById('hint')!;
  for (const [m, label, tip] of MODES) {
    const b = h('button', { class: 'mode', title: tip, onclick: () => app.setMode(m) }, label);
    b.dataset.mode = m;
    toolbar.append(b);
  }
  d.modeListeners.add((m) => {
    toolbar.querySelectorAll<HTMLButtonElement>('button.mode').forEach((b) => b.classList.toggle('on', b.dataset.mode === m));
    hint.textContent = MODES.find((x) => x[0] === m)![2];
  });

  // ---------------------------------------------------------------- monitors
  const previewBox = document.getElementById('preview')!;
  const programBox = document.getElementById('program')!;
  previewBox.append(app.views.preview);
  programBox.append(app.views.program);
  refreshers.push(() => {
    const op = app.cameras.operated.record;
    document.getElementById('preview-title')!.textContent = `Preview · ${op.name}${op.targetId ? ` → ${objName(op.targetId)}` : ''}`;
    document.getElementById('program-title')!.textContent = `Program · ${camName(app.views.programId)}`;
    document.getElementById('rec-dot')!.classList.toggle('on', d.video.recording);
  });

  // ---------------------------------------------------------------- camera strip (process 8)
  const strip = document.getElementById('strip')!;
  const buildStrip = () => {
    strip.replaceChildren(
      ...app.cameras.list().map((r) => {
        const id = r.record.id;
        const card = h(
          'div',
          { class: 'cam-card', title: 'Click: put on Program (camera_choice). ✎: operate this camera.', onclick: () => d.manualSwitch.select(id, 'click') },
          app.views.thumb(id),
          h('div', { class: 'cam-name' }, h('span', { class: 'swatch', style: { background: r.record.color } }), r.record.name),
          h('button', { class: 'operate', title: 'Operate this camera (Preview)', onclick: (e: Event) => { e.stopPropagation(); app.cameras.setOperated(id); } }, '✎'),
          h('div', { class: 'dwell' }),
        );
        card.dataset.id = id;
        return card;
      }),
    );
  };
  app.cameras.onChange(buildStrip);
  buildStrip();
  refreshers.push(() => {
    strip.querySelectorAll<HTMLElement>('.cam-card').forEach((c) => {
      c.classList.toggle('program', c.dataset.id === app.views.programId);
      c.classList.toggle('operated', c.dataset.id === app.cameras.operatedId);
      const dw = c.querySelector<HTMLElement>('.dwell')!;
      const dwell = d.manualSwitch.dwell;
      const p = dwell && dwell.cameraId === c.dataset.id ? dwell.progress : 0;
      dw.style.width = `${p * 100}%`;
    });
  });

  // ---------------------------------------------------------------- tabs
  const op = () => app.cameras.operated.record;
  const tabs: [string, HTMLElement][] = [];

  // Camera tab — processes 1 and 2
  tabs.push([
    'Camera',
    h(
      'div',
      {},
      section(
        'Manual camera control',
        1,
        add(select('Operated camera', camOptions, () => app.cameras.operatedId, (v) => app.cameras.setOperated(v))),
        live((el) => {
          const c = op();
          el.textContent = `pos (${c.position.x.toFixed(2)}, ${c.position.y.toFixed(2)}, ${c.position.z.toFixed(2)}) · yaw ${THREE.MathUtils.radToDeg(c.yaw).toFixed(0)}° · pitch ${THREE.MathUtils.radToDeg(c.pitch).toFixed(0)}° · roll ${THREE.MathUtils.radToDeg(c.roll).toFixed(0)}°`;
        }, 'div', 'readout'),
        add(slider('Field of view', 10, 110, 1, () => op().fov, (v) => d.manual.specify({ source: 'slider', fov: v }), (v) => `${v.toFixed(0)}°`)),
        add(slider('Zoom', 1, 8, 0.05, () => op().zoom, (v) => d.manual.specify({ source: 'slider', zoom: v }), (v) => `${v.toFixed(2)}×`)),
        add(slider('Focus distance', 0.3, 40, 0.1, () => op().focusDistance, (v) => (op().focusDistance = v), (v) => `${v.toFixed(1)} m`)),
        add(slider('Aperture (bokeh)', 0, 10, 0.1, () => op().aperture, (v) => (op().aperture = v), (v) => v.toFixed(1))),
        add(slider('Stabilization', 0, 1, 0.01, () => op().stabilization, (v) => (op().stabilization = v))),
        add(slider('Smoothing', 0, 1, 0.01, () => op().smoothing, (v) => (op().smoothing = v))),
        h(
          'div',
          { class: 'locks' },
          h('span', {}, 'Axis locks'),
          ...(['x', 'y', 'z', 'yaw', 'pitch', 'roll'] as const).map((k) => add(checkbox(k, () => op().locks[k], (v) => (op().locks[k] = v)))),
        ),
        swap(() => `${op().id}|${op().targetId}|${op().targetSource}`, () => {
          const c = op();
          return h('span', {},
            h('span', {}, `Target: ${c.targetId ? `${objName(c.targetId)} (${c.targetSource})` : 'none'} `),
            c.targetId ? h('button', { onclick: () => app.cameras.operated.setTarget(null, null) }, 'Release') : '',
          );
        }, 'div', 'row target'),
        h('p', { class: 'help' }, 'Click the Preview, then: W/S/A/D move · E/Q up/down · arrows pan/tilt · , . roll · Z/X zoom · Shift faster · drag = pan/tilt · wheel = zoom. In VR: hold the right grip to grab the camera, right stick zooms.'),
      ),
      section(
        'Gaze-based autofocus',
        2,
        add(checkbox('Enable gaze autofocus', () => d.gaze.enabled, (v) => d.gaze.setEnabled(v))),
        add(slider('Focus pull time', 0.05, 2, 0.05, () => d.gaze.pullTime, (v) => (d.gaze.pullTime = v), (v) => `${v.toFixed(2)} s`)),
        live((el) => (el.textContent = d.gaze.enabled ? `Gaze target: ${d.gaze.target?.name ?? '— (look at / hover an object)'} · focus ${op().focusDistance.toFixed(2)} m` : 'Off'), 'div', 'readout'),
        h('p', { class: 'help' }, 'Desktop: the mouse pointer over the 3D view stands in for gaze. VR: the centre of your view.'),
      ),
    ),
  ]);

  // Targeting tab — processes 3, 4, 6, 7
  let typed = '';
  const talk = h('button', { class: 'talk' }, '🎙 Hold to talk (V)');
  talk.addEventListener('pointerdown', () => d.voice.pushToTalk(true));
  talk.addEventListener('pointerup', () => d.voice.pushToTalk(false));
  talk.addEventListener('pointerleave', () => d.voice.speech.listening && d.voice.pushToTalk(false));
  const cmdInput = h('input', { type: 'text', placeholder: 'or type a command, e.g. "target the robot"', oninput: (e: Event) => (typed = (e.target as HTMLInputElement).value) });
  cmdInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && typed.trim()) d.voice.handleCommand(typed.trim());
  });

  tabs.push([
    'Targeting',
    h(
      'div',
      {},
      section(
        'Gesture-based viewfinding',
        3,
        add(select('Framing method', [['dolly', 'Move camera to frame'], ['zoom', 'Aim and zoom from current position']], () => d.viewfinder.method, (v) => (d.viewfinder.method = v))),
        h('div', { class: 'row' }, h('button', { onclick: () => app.setMode('viewfinder') }, '⬚ Frame in 3D view')),
        live((el) => (el.textContent = d.viewfinder.lastGesture ? `Last frame (${d.viewfinder.lastGesture.from}): ${d.viewfinder.targets.map(objName).join(', ') || 'no objects'}` : 'No frame yet'), 'div', 'readout'),
        h('p', { class: 'help' }, 'Desktop: Shift-drag (or Frame mode) a rectangle in the 3D view. VR: form a frame with thumbs and index fingers of both hands and hold it still, or press both triggers.'),
      ),
      section(
        'Voice-directed object targeting',
        4,
        h('div', { class: 'row' }, talk, live((el) => (el.textContent = d.voice.speech.supported ? d.voice.state : 'speech recognition unavailable — type instead'), 'span', 'state')),
        h('div', { class: 'row' }, cmdInput, h('button', { onclick: () => typed.trim() && d.voice.handleCommand(typed.trim()) }, 'Send')),
        live((el) => {
          const v = d.voice.voiceTarget;
          el.replaceChildren(
            h('div', {}, h('b', {}, 'spoken_command: '), d.voice.spokenCommand ? `"${d.voice.spokenCommand}"` : '—'),
            h('div', {}, h('b', {}, 'voice_target: '), v ? (v.verb === 'release' ? 'release target' : `${v.verb} → ${v.objectName} (match ${v.score.toFixed(2)})`) : '—'),
          );
        }, 'div', 'readout'),
        h('p', { class: 'help' }, 'Try: "target Alice", "follow the ball", "look at the robot", "focus on the tree", "frame the golden statue", "release". Directs the operated camera.'),
      ),
      section(
        'Automatic active-speaker tracking',
        6,
        add(checkbox('Enable speaker tracking', () => d.speaker.enabled, (v) => { d.speaker.enabled = v; app.log(6, 'enabled', String(v)); })),
        add(select('Camera', camOptions, () => d.speaker.cameraId, (v) => (d.speaker.cameraId = v))),
        add(slider('Voice-level threshold', 0.05, 0.95, 0.01, () => d.speaker.threshold, (v) => (d.speaker.threshold = v))),
        add(select('Real microphone for', [['-1', 'nobody (all simulated)'], ['0', 'Alice'], ['1', 'Bob'], ['2', 'Chen'], ['3', 'Dana']], () => String(d.speaker.realMicFor), (v) => d.speaker.useRealMicrophone(Number(v)).catch((e) => alert(`Microphone unavailable: ${e.message}`)))),
        live((el) => {
          const ids = app.world.participantIds;
          el.replaceChildren(...d.speaker.levels.map((l, i) => bar(objName(ids[i]), l, 1, { threshold: d.speaker.threshold, active: d.speaker.activeSpeaker?.participantId === ids[i] })));
        }, 'div', 'bars'),
        live((el) => (el.textContent = `Active speaker: ${d.speaker.enabled ? objName(d.speaker.activeSpeaker?.participantId) : 'off'}`), 'div', 'readout'),
      ),
      section(
        'Activity-based camera targeting',
        7,
        add(checkbox('Enable activity targeting', () => d.activity.enabled, (v) => { d.activity.enabled = v; app.log(7, 'enabled', String(v)); })),
        live((el) => {
          if (el.dataset.sig === camOptions().map((c) => c[0]).join()) return;
          el.dataset.sig = camOptions().map((c) => c[0]).join();
          el.replaceChildren(h('span', {}, 'Cameras'), ...camOptions().map(([id, name]) => {
            const [c, r] = checkbox(name, () => d.activity.cameraIds.includes(id), (v) => (d.activity.cameraIds = v ? [...d.activity.cameraIds, id] : d.activity.cameraIds.filter((x) => x !== id)));
            r();
            return c;
          }));
        }, 'div', 'locks'),
        add(checkbox('Cut Program to the closest of these cameras (active_camera)', () => d.activity.autoCut, (v) => (d.activity.autoCut = v))),
        add(slider('Heat half-life', 0.5, 8, 0.1, () => d.activity.halfLife, (v) => (d.activity.halfLife = v), (v) => `${v.toFixed(1)} s`)),
        live((el) => {
          const top = [...d.activity.heat.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
          const max = Math.max(10, ...top.map((t) => t[1]));
          el.replaceChildren(...top.map(([id, v]) => bar(objName(id), v, max, { active: d.activity.hotObject?.objectId === id, color: '#ff7a3d' })));
        }, 'div', 'bars'),
        live((el) => (el.textContent = `Hot object: ${d.activity.enabled ? objName(d.activity.hotObject?.objectId) : 'off'} · events: ${d.activity.recentEvents.slice(0, 4).map((e) => `${e.type}(${objName(e.objectId)})`).join(', ')}`), 'div', 'readout'),
      ),
    ),
  ]);

  // Track tab — process 5
  tabs.push([
    'Track',
    h(
      'div',
      {},
      section(
        'Camera motion along a virtual track',
        5,
        h('div', { class: 'row' },
          h('button', { onclick: () => app.setMode(app.mode === 'track' ? 'navigate' : 'track') }, '✏️ Draw track'),
          h('button', { onclick: () => d.track.undo() }, 'Undo point'),
          h('button', { onclick: () => d.track.clear() }, 'Clear'),
        ),
        live((el) => (el.textContent = `camera_path: ${d.track.points.length} point(s)${d.track.running ? ' · running' : ''}`), 'div', 'readout'),
        add(slider('Duration', 2, 30, 0.5, () => d.track.duration, (v) => (d.track.duration = v), (v) => `${v.toFixed(1)} s`)),
        add(slider('Smoothing (ease in/out)', 0, 1, 0.01, () => d.track.smoothing, (v) => (d.track.smoothing = v))),
        add(slider('Point height above surface', 0, 4, 0.1, () => d.track.heightOffset, (v) => (d.track.heightOffset = v), (v) => `${v.toFixed(1)} m`)),
        add(select('Orientation', [['path', 'Look along the track'], ['target', 'Keep tracking the target'], ['fixed', 'Keep current orientation']], () => d.track.lookMode, (v) => (d.track.lookMode = v))),
        add(checkbox('Loop', () => d.track.loop, (v) => (d.track.loop = v))),
        h('div', { class: 'row' },
          h('button', { class: 'primary', onclick: () => d.track.start() }, '▶ Run camera along track'),
          h('button', { onclick: () => d.track.stop() }, '■ Stop'),
        ),
        h('p', { class: 'help' }, 'Moves the operated camera. In VR: switch to Draw track and press the right trigger to drop points at the controller.'),
      ),
    ),
  ]);

  // Producer tab — processes 8 and 9
  const rules = d.autoSwitch.rules;
  tabs.push([
    'Producer',
    h(
      'div',
      {},
      section(
        'Manual multicamera switching',
        8,
        add(select('Transition', [['cut', 'Cut'], ['fade', 'Fade']], () => d.manualSwitch.transition, (v) => (d.manualSwitch.transition = v))),
        add(checkbox('Gaze dwell switching', () => d.manualSwitch.dwellEnabled, (v) => (d.manualSwitch.dwellEnabled = v))),
        add(slider('Dwell time', 0.5, 4, 0.1, () => d.manualSwitch.dwellTime, (v) => (d.manualSwitch.dwellTime = v), (v) => `${v.toFixed(1)} s`)),
        live((el) => (el.textContent = `camera_choice: ${d.manualSwitch.cameraChoice ? `${camName(d.manualSwitch.cameraChoice.cameraId)} (${d.manualSwitch.cameraChoice.reason})` : '—'}`), 'div', 'readout'),
        h('p', { class: 'help' }, 'Click a camera in the strip or its gizmo in the 3D view, or rest your gaze (pointer) on a gizmo.'),
      ),
      section(
        'Automatic multicamera switching',
        9,
        add(checkbox('Enable automatic switching', () => rules.enabled, (v) => { d.autoSwitch.setEnabled(v); d.video.auto(v); })),
        add(select<SwitchMode>('Rule', [['round-robin', 'Round-robin'], ['proximity', 'Proximity to the action'], ['recent-target', 'Most recent target change'], ['heat', 'Heat of the camera target']], () => rules.mode, (v) => (rules.mode = v))),
        add(slider('Min shot duration', 0.5, 15, 0.5, () => rules.minShot, (v) => (rules.minShot = v), (v) => `${v.toFixed(1)} s`)),
        add(slider('Max shot duration', 2, 60, 1, () => rules.maxShot, (v) => (rules.maxShot = v), (v) => `${v.toFixed(0)} s`)),
        add(select('Transition', [['cut', 'Cut'], ['fade', 'Fade']], () => rules.transition, (v) => (rules.transition = v))),
        add(slider('Fade duration', 0.1, 3, 0.1, () => rules.fadeDuration, (v) => (rules.fadeDuration = v), (v) => `${v.toFixed(1)} s`)),
        live((el) => {
          if (el.dataset.sig === camOptions().map((c) => c[0]).join()) return;
          el.dataset.sig = camOptions().map((c) => c[0]).join();
          el.replaceChildren(h('span', {}, 'Candidates'), ...camOptions().map(([id, name]) => {
            const [c, r] = checkbox(name, () => rules.candidates.includes(id), (v) => (rules.candidates = v ? [...rules.candidates, id] : rules.candidates.filter((x) => x !== id)));
            r();
            return c;
          }));
        }, 'div', 'locks'),
        live((el) => (el.textContent = rules.enabled ? `Shot ${d.autoSwitch.shotAge.toFixed(1)} s · active_camera: ${d.autoSwitch.activeCamera ? `${camName(d.autoSwitch.activeCamera.cameraId)} (${d.autoSwitch.activeCamera.reason})` : '—'}` : 'Off'), 'div', 'readout'),
      ),
    ),
  ]);

  // Capture tab — processes 10 and 11
  const player = h('video', { controls: true, class: 'player' });
  const recList = h('div', { class: 'reclist' });
  const renderRecs = () =>
    recList.replaceChildren(
      ...d.video.recordings.map((r) =>
        h('div', { class: 'rec' },
          h('span', {}, `#${r.id} · ${r.duration.toFixed(1)} s · ${d.video.extension(r).toUpperCase()} · ${r.trigger}`),
          h('button', { onclick: () => d.video.play(r, player) }, '▶ Play'),
          h('a', { href: r.url, download: `system-x-${r.id}.${d.video.extension(r)}` }, 'Download'),
        ),
      ),
    );
  d.video.onUpdate = renderRecs;
  const traceFile = h('input', { type: 'file', accept: 'application/json', style: { display: 'none' } });
  traceFile.addEventListener('change', async () => {
    const f = traceFile.files?.[0];
    if (f) d.scene3d.importJSON(await f.text());
  });
  const timeline = h('input', { type: 'range', min: 0, max: 1, step: 0.01, class: 'timeline' });
  timeline.addEventListener('input', () => {
    d.scene3d.playing = false;
    d.scene3d.seek(Number(timeline.value) * d.scene3d.duration);
  });
  refreshers.push(() => {
    if (document.activeElement !== timeline) timeline.value = String(d.scene3d.duration ? d.scene3d.replayTime / d.scene3d.duration : 0);
  });

  tabs.push([
    'Capture',
    h(
      'div',
      {},
      section(
        'Video capture and playback',
        10,
        h('div', { class: 'row' },
          swap(() => String(d.video.recording), () => d.video.recording ? h('button', { class: 'danger', onclick: () => d.video.stop() }, '■ Stop') : h('button', { class: 'primary', onclick: () => d.video.start('manual') }, '● Record')),
          live((el) => (el.textContent = d.video.recording ? `${d.video.elapsed.toFixed(1)} s` : ''), 'span', 'state'),
          add(select('Source', [['program', 'Program'], ['preview', 'Preview']], () => d.video.source, (v) => (d.video.source = v))),
        ),
        add(checkbox('Record automatically during track runs and automatic switching', () => d.video.autoRecord, (v) => (d.video.autoRecord = v))),
        h('div', { class: 'readout' }, `Format: ${d.video.mime ? d.video.mime.split(';')[0] : 'MediaRecorder unsupported'}${d.video.mime.includes('mp4') ? '' : ' (MP4 not supported by this browser; WebM is used)'}`),
        recList,
        player,
      ),
      section(
        '3D scene capture and replay',
        11,
        h('div', { class: 'row' },
          swap(() => String(d.scene3d.recording), () => d.scene3d.recording ? h('button', { class: 'danger', onclick: () => d.scene3d.stopRecording() }, '■ Stop 3D recording') : h('button', { class: 'primary', onclick: () => d.scene3d.startRecording() }, '● Record 3D')),
          swap(() => `${d.scene3d.replaying}|${d.scene3d.traces.length > 0}`, () => d.scene3d.replaying ? h('button', { onclick: () => d.scene3d.stopReplay() }, '⏏ Back to live') : h('button', { onclick: () => d.scene3d.startReplay(), disabled: !d.scene3d.traces.length }, '▶ Replay')),
          swap(() => `${d.scene3d.replaying}|${d.scene3d.playing}`, () => d.scene3d.replaying ? h('button', { onclick: () => (d.scene3d.playing = !d.scene3d.playing) }, d.scene3d.playing ? '⏸ Pause' : '▶ Play') : ''),
        ),
        timeline,
        add(slider('Replay speed', 0.1, 3, 0.1, () => d.scene3d.speed, (v) => (d.scene3d.speed = v), (v) => `${v.toFixed(1)}×`)),
        add(checkbox('Show motion trails', () => true, (v) => d.scene3d.showTrails(v))),
        live((el) => (el.textContent = `object_traces: ${d.scene3d.traces.length} frames · ${d.scene3d.duration.toFixed(1)} s · ${Object.keys(d.scene3d.traces[0]?.objects ?? {}).length} objects · ${d.net.count} networked operator(s) connected${d.scene3d.replaying ? ` · replay ${d.scene3d.replayTime.toFixed(1)} s` : ''}`), 'div', 'readout'),
        h('div', { class: 'row' },
          h('button', { onclick: () => download('object_traces.json', d.scene3d.exportJSON()), }, 'Export traces'),
          h('button', { onclick: () => traceFile.click() }, 'Import traces'),
          traceFile,
        ),
        h('p', { class: 'help' }, 'Replay drives the live scene, so it can be watched from the 3D view, through any virtual camera, or in VR. Open the app in a second tab to add a networked operator.'),
      ),
    ),
  ]);

  // Mixed reality tab — process 12
  const camBox = h('div', { class: 'webcam' });
  const camDots = h('div', { class: 'dots' });
  camBox.addEventListener('click', (e) => {
    if (!d.mr.source) return;
    const r = camBox.getBoundingClientRect();
    d.mr.setImagePoint((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
  });
  const photo = h('input', { type: 'file', accept: 'image/*', style: { display: 'none' } });
  photo.addEventListener('change', () => photo.files?.[0] && d.mr.useImage(photo.files[0]));
  const colors = ['#ff4757', '#2ed573', '#1e90ff'];
  const renderMR = () => {
    if (d.mr.source && d.mr.source.parentElement !== camBox) camBox.replaceChildren(d.mr.source, camDots);
    camDots.replaceChildren(
      ...d.mr.pairs.map((p, i) => (p.image ? h('div', { class: 'dot', style: { left: `${p.image.u * 100}%`, top: `${p.image.v * 100}%`, background: colors[i] } }, String(i + 1)) : '')),
    );
  };
  d.mr.onUpdate = renderMR;
  tabs.push([
    'Mixed reality',
    h(
      'div',
      {},
      section(
        'Mixed reality camera alignment',
        12,
        h('div', { class: 'row' },
          h('button', { onclick: () => d.mr.startWebcam().catch((e) => alert(`Webcam unavailable: ${e.message}`)) }, '📷 Start webcam'),
          h('button', { onclick: () => photo.click() }, 'Use a photo'),
          photo,
        ),
        camBox,
        swap(() => JSON.stringify([d.mr.activePair, d.mr.pairs]), () => h('div', {},
            ...d.mr.pairs.map((p, i) =>
              h('div', { class: `pair ${i === d.mr.activePair ? 'active' : ''}`, onclick: () => { d.mr.activePair = i; renderMR(); } },
                h('span', { class: 'swatch', style: { background: colors[i] } }),
                `Pair ${i + 1}: image ${p.image ? '✓' : '○'} · scene ${p.world ? '✓' : '○'}`,
              ),
            ),
          ), 'div', 'pairs'),
        h('div', { class: 'row' }, h('button', { onclick: () => app.setMode('calibrate') }, '🎯 Pick scene point in 3D view')),
        add(slider('Webcam vertical FOV', 20, 90, 1, () => d.mr.webcamFov, (v) => (d.mr.webcamFov = v), (v) => `${v.toFixed(0)}°`)),
        h('div', { class: 'row' },
          swap(() => String(d.mr.complete), () => h('button', { class: 'primary', disabled: !d.mr.complete, onclick: () => d.mr.align() }, 'Align virtual camera')),
          h('button', { onclick: () => d.mr.reset() }, 'Reset'),
        ),
        live((el) => (el.textContent = d.mr.lastRms !== null ? `aligned_camera: Cam MR · reprojection error ${(d.mr.lastRms * 100).toFixed(2)}% of frame width — composite shown in Preview and its strip thumbnail` : 'Click a feature in the webcam image, then the same feature in the 3D view (Calibrate mode). Repeat for three points.'), 'div', 'readout'),
      ),
    ),
  ]);

  // Log tab
  const logEl = h('div', { class: 'log' });
  const renderLog = () =>
    logEl.replaceChildren(
      ...d.logEntries.slice(0, 80).map((e) => h('div', { class: 'log-row' }, h('span', { class: 'pbadge' }, `P${e.process}`), h('span', { class: 'log-step' }, e.step), h('span', { class: 'log-detail' }, e.detail))),
    );
  let logDirty = true;
  d.logListeners.add(() => (logDirty = true));
  tabs.push(['Log', h('div', {}, h('p', { class: 'help' }, 'Every transformation of the design, as it happens. Hover a badge for its process.'), logEl)]);
  refreshers.push(() => {
    if (!logDirty) return;
    logDirty = false;
    renderLog();
    logEl.querySelectorAll<HTMLElement>('.pbadge').forEach((b) => (b.title = PROCESS_NAMES[Number(b.textContent!.slice(1))]));
  });

  const nav = document.getElementById('tabs')!;
  const panels = document.getElementById('panels')!;
  tabs.forEach(([name, el], i) => {
    el.classList.add('panel');
    el.hidden = i !== 0;
    panels.append(el);
    const b = h('button', { class: i === 0 ? 'on' : '', onclick: () => {
      nav.querySelectorAll('button').forEach((x) => x.classList.remove('on'));
      b.classList.add('on');
      panels.querySelectorAll<HTMLElement>('.panel').forEach((p) => (p.hidden = p !== el));
    } }, name);
    nav.append(b);
  });

  // header status
  const status = document.getElementById('status')!;
  refreshers.push(() => {
    status.textContent = `${d.voice.speech.supported ? 'speech ✓' : 'speech ✗'} · peers ${d.net.count}${app.world.paused ? ' · REPLAY' : ''}`;
  });

  setInterval(() => refreshers.forEach((r) => r()), 150);
}

function download(name: string, text: string) {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'application/json' })), download: name });
  a.click();
}
