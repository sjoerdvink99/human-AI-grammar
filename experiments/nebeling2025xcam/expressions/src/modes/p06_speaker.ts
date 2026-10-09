// Process 6: (scene_1 + camera_1 + microphone_levels_1*) -> [tool_1 select] -> active_speaker_1 (selection record)
//   -> [tool_1 modify] -> camera_7 -> [tool_1 translate] -> view_6
import type { AppContext, Mode } from '../context';
import type { CameraPanel } from '../ui';
import { el, section, slider, select, button, Bars, hex } from '../ui';
import { ActiveSpeaker, selectActiveSpeaker, smoothLevels, SpeakerParams, DEFAULT_SPEAKER_PARAMS } from '../speaker';
import { shotFor, ShotSize } from '../camera';
import { GoalFollower } from './common';

export function speakerMode(ctx: AppContext, panel: CameraPanel): Mode {
  const follower = new GoalFollower(ctx, 3);
  const params: SpeakerParams = { ...DEFAULT_SPEAKER_PARAMS };
  let smoothed: Record<string, number> = {};
  let active: ActiveSpeaker = { personId: null, since: 0 };
  let size: ShotSize = 'medium';
  const bars = new Bars();
  const info = el('div', { class: 'mono small' }, 'active_speaker: —');
  // real microphone mapped onto one person (optional)
  let stream: MediaStream | null = null;
  let analyser: AnalyserNode | null = null;
  let audioCtx: AudioContext | null = null;

  async function useMic(person: string) {
    stream?.getTracks().forEach((t) => t.stop());
    audioCtx?.close();
    stream = null;
    analyser = null;
    audioCtx = null;
    ctx.sim.realMicPerson = null;
    if (person === 'none') return;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      audioCtx = new AudioContext();
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 512;
      audioCtx.createMediaStreamSource(stream).connect(analyser);
      ctx.sim.realMicPerson = person;
    } catch {
      info.textContent = 'Microphone not available.';
    }
  }
  const micSelect = select('My microphone is', [['none', 'not used (all simulated)'], ...ctx.sim.persons.map((p) => [p.id, `${p.name}'s mic`] as [string, string])], 'none', (v) => useMic(v));

  return {
    key: 'speaker',
    label: 'Active speaker',
    processes: 'P6',
    hint: 'Automatic: the camera cuts to whoever is talking, based on the microphone levels.',
    orbitLeft: true,
    mount(side) {
      panel.label.textContent = 'view_6';
      active = { personId: null, since: 0 };
      side.append(
        panel.el,
        section(
          'Microphone levels',
          bars.el,
          info,
          slider('Speaking threshold', 0.05, 0.9, 0.01, params.threshold, (v) => (params.threshold = v)).row,
          slider('Minimum hold', 0, 6, 0.1, params.holdSeconds, (v) => (params.holdSeconds = v), undefined, ' s').row,
          select<ShotSize>('Shot', [['close', 'Close-up'], ['medium', 'Medium'], ['wide', 'Wide']], size, (v) => (size = v)).row,
          micSelect.row,
          el('div', { class: 'row' }, el('span', { class: 'small muted' }, 'Simulate:'), ...ctx.sim.persons.map((p) => button(`${p.name} talks`, () => ctx.sim.forceSpeaker(p.id, 5)))),
        ),
      );
    },
    unmount() {
      ctx.sim.setHalo(null);
      follower.stop();
    },
    update(dt) {
      if (analyser) {
        const buf = new Float32Array(analyser.fftSize);
        analyser.getFloatTimeDomainData(buf);
        ctx.sim.realMicLevel = Math.min(1, Math.sqrt(buf.reduce((a, x) => a + x * x, 0) / buf.length) * 8);
      }
      const levels: Record<string, number> = {};
      for (const p of ctx.sim.persons) levels[p.id] = p.mic ?? 0;
      smoothed = smoothLevels(smoothed, levels, dt);
      // [tool_1 select]
      const next = selectActiveSpeaker(smoothed, active, ctx.sim.time, params);
      const changed = next.personId !== active.personId;
      active = next;
      bars.update(
        ctx.sim.persons.map((p) => ({ id: p.id, label: p.name, value: smoothed[p.id] ?? 0, max: 1, color: hex(p.color), highlight: p.id === active.personId })),
        params.threshold,
      );
      ctx.sim.setHalo(active.personId);
      if (active.personId) {
        info.textContent = `active_speaker: ${ctx.sim.get(active.personId)!.name} (since ${(ctx.sim.time - active.since).toFixed(1)} s)`;
        // [tool_1 modify]: frame the speaker from the front; commit a version on each cut
        const shot = shotFor(ctx.sim.subject(active.personId)!, size, 'eye', 'front');
        if (changed) ctx.camera.commit(`P6 speaker → ${ctx.sim.get(active.personId)!.name}`, shot); // hard cut
        follower.setGoal(shot); // then follow the speaker smoothly
      }
      follower.update(dt);
    },
    render() {
      panel.render();
    },
  };
}
