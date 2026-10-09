// Process 4: (scene_1 + camera_1) -> [human specify] -> utterance_1 (instruction audio) -> [tool_2 translate] -> spoken_command_1 (language)
//   -> [tool_1 extract] -> voice_target_1 (selection record) -> [tool_1 modify] -> camera_5 -> [tool_1 translate] -> view_4
import type { AppContext, Mode } from '../context';
import type { CameraPanel } from '../ui';
import { el, section, button, checkbox } from '../ui';
import { parseVoiceCommand, VoiceTarget } from '../voice';
import { shotFor, Subject } from '../camera';
import type { CameraRecord } from '../state';
import { GoalFollower } from './common';

/* eslint-disable @typescript-eslint/no-explicit-any */
type SR = any;

/** [tool_1 modify]: voice_target -> camera record */
export function voiceShot(ctx: AppContext, vt: VoiceTarget, current: CameraRecord): CameraRecord | null {
  const subs = vt.targets.map((id) => ctx.sim.subject(id)).filter((s): s is Subject => !!s);
  if (!subs.length) return null;
  if (subs.length === 1) return shotFor(subs[0], vt.shot, vt.angle, vt.side, current);
  // group: centroid + spread
  const cx = subs.reduce((a, s) => a + s.center[0], 0) / subs.length;
  const cz = subs.reduce((a, s) => a + s.center[2], 0) / subs.length;
  const spread = Math.max(...subs.map((s) => Math.hypot(s.center[0] - cx, s.center[2] - cz) + s.radius));
  const persons = subs.filter((s) => s.heading !== undefined && s.height);
  const heading = persons.length ? Math.atan2(persons.reduce((a, s) => a + Math.sin(s.heading!), 0), persons.reduce((a, s) => a + Math.cos(s.heading!), 0)) : 0;
  const group: Subject = { center: [cx, 0.9, cz], radius: spread + 0.4, heading };
  return shotFor(group, vt.shot === 'close' ? 'medium' : vt.shot, vt.angle, vt.side, current);
}

export function voiceMode(ctx: AppContext, panel: CameraPanel): Mode {
  const follower = new GoalFollower(ctx, 2.5);
  const Recognition: SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  let recog: SR = null;
  let stream: MediaStream | null = null;
  let analyser: AnalyserNode | null = null;
  let audioCtx: AudioContext | null = null;
  let target: VoiceTarget | null = null;
  let tracking = true;
  let listening = false;

  const meter = el('div', { class: 'meter' }, el('div', { class: 'fill' }));
  const status = el('div', { class: 'small muted' }, Recognition ? 'Ready. Hold the button (or the space bar) and speak.' : 'Speech recognition is not available in this browser — type the command instead.');
  const transcript = el('input', { type: 'text', class: 'wide', placeholder: 'spoken_command — e.g. "close-up of Bob from the left"' });
  const record = el('pre', { class: 'mono small record' }, '—');
  const talk = button('🎙 Hold to talk', () => {}, 'primary big');

  function apply(text: string) {
    // [tool_1 extract]
    const vt = parseVoiceCommand(text, ctx.sim.objects.filter((o) => o.kind !== 'marker'), target);
    if (!vt) {
      record.textContent = `Not understood: "${text}".\nTry "close-up of Alice", "wide shot of everyone from above", "the ball from behind".`;
      return;
    }
    target = vt;
    record.textContent = JSON.stringify({ targets: vt.targets, shot: vt.shot, angle: vt.angle, side: vt.side, understood: vt.matched }, null, 1);
    const shot = voiceShot(ctx, vt, ctx.camera.live);
    if (shot) follower.setGoal(shot, 'P4 voice');
  }

  async function start() {
    if (listening) return;
    listening = true;
    talk.classList.add('active');
    // utterance_1: live microphone audio (level meter)
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      audioCtx = new AudioContext();
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 512;
      audioCtx.createMediaStreamSource(stream).connect(analyser);
    } catch {
      status.textContent = 'Microphone not available — type the command instead.';
    }
    if (Recognition) {
      // [tool_2 translate]: utterance (audio) -> spoken_command (language)
      recog = new Recognition();
      recog.lang = 'en-US';
      recog.interimResults = true;
      recog.continuous = false;
      recog.onresult = (ev: any) => {
        const text = Array.from(ev.results as ArrayLike<any>).map((r: any) => r[0].transcript).join(' ');
        transcript.value = text;
        if (ev.results[ev.results.length - 1].isFinal) apply(text);
      };
      recog.onerror = (ev: any) => (status.textContent = `Speech recognition error: ${ev.error}. You can type the command.`);
      recog.onend = () => stop();
      recog.start();
      status.textContent = 'Listening…';
    }
  }
  function stop() {
    if (!listening) return;
    listening = false;
    talk.classList.remove('active');
    try {
      recog?.stop();
    } catch {
      /* already stopped */
    }
    stream?.getTracks().forEach((t) => t.stop());
    audioCtx?.close();
    stream = null;
    analyser = null;
    audioCtx = null;
    if (Recognition) status.textContent = 'Ready. Hold the button (or the space bar) and speak.';
  }
  talk.addEventListener('pointerdown', () => start());
  talk.addEventListener('pointerup', () => recog ? recog.stop() : stop());
  talk.addEventListener('pointerleave', () => listening && (recog ? recog.stop() : stop()));
  transcript.addEventListener('keydown', (e) => e.key === 'Enter' && apply(transcript.value));
  const space = (e: KeyboardEvent) => {
    if (e.code !== 'Space' || document.activeElement === transcript) return;
    e.preventDefault();
    if (e.type === 'keydown' && !e.repeat) start();
    if (e.type === 'keyup') recog ? recog.stop() : stop();
  };

  return {
    key: 'voice',
    label: 'Voice',
    processes: 'P4',
    hint: 'Tell the camera what to shoot: "close-up of Alice", "wide shot of everyone from above", "the ball from behind".',
    orbitLeft: true,
    mount(side) {
      panel.label.textContent = 'view_4';
      side.append(
        panel.el,
        section(
          'Voice command',
          el('div', { class: 'row' }, talk, meter),
          status,
          el('div', { class: 'row' }, transcript, button('Apply', () => apply(transcript.value))),
          el('div', { class: 'small muted' }, 'Subjects: Alice, Bob, Carol, everyone, table, ball, plant, lamp · shots: close-up, medium, wide · angles: from above, low angle, top-down · sides: front, behind, left, right'),
          checkbox('Keep tracking the subject after the command', tracking, (v) => (tracking = v)).row,
          el('details', { open: '' }, el('summary', {}, 'voice_target record'), record),
        ),
      );
      window.addEventListener('keydown', space);
      window.addEventListener('keyup', space);
    },
    unmount() {
      stop();
      follower.stop();
      window.removeEventListener('keydown', space);
      window.removeEventListener('keyup', space);
    },
    update(dt) {
      if (analyser) {
        const buf = new Float32Array(analyser.fftSize);
        analyser.getFloatTimeDomainData(buf);
        const rms = Math.sqrt(buf.reduce((a, x) => a + x * x, 0) / buf.length);
        (meter.firstElementChild as HTMLElement).style.width = `${Math.min(100, rms * 400)}%`;
      } else (meter.firstElementChild as HTMLElement).style.width = '0%';
      if (target && tracking && follower.goal) {
        const shot = voiceShot(ctx, target, ctx.camera.live);
        if (shot && target.side !== 'current') follower.setGoal(shot);
      }
      follower.update(dt);
    },
    render() {
      panel.render();
    },
  };
}
