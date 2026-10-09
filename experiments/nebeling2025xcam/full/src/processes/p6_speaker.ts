import type { App } from '../app';
import type { ActiveSpeaker } from '../types';

export interface SpeakerSelectorState {
  current: string | null;
  candidate: string | null;
  candidateSince: number;
  lastAbove: number;
}

/**
 * tool_1 select (pure): microphone_levels → active_speaker.
 * A participant becomes active once their level stays above the threshold for `hold` seconds
 * and is louder than everyone else; the current speaker is kept through pauses shorter than `release`.
 */
export function selectActiveSpeaker(
  levels: number[],
  ids: string[],
  threshold: number,
  now: number,
  s: SpeakerSelectorState,
  hold = 0.4,
  release = 1.5,
): SpeakerSelectorState {
  let loudest = -1;
  for (let i = 0; i < levels.length; i++) if (levels[i] >= threshold && (loudest < 0 || levels[i] > levels[loudest])) loudest = i;
  const loudId = loudest >= 0 ? ids[loudest] : null;
  const next = { ...s };
  if (s.current && levels[ids.indexOf(s.current)] >= threshold) next.lastAbove = now;
  if (loudId && loudId !== s.current) {
    if (s.candidate !== loudId) {
      next.candidate = loudId;
      next.candidateSince = now;
    } else if (now - s.candidateSince >= hold) {
      next.current = loudId;
      next.lastAbove = now;
      next.candidate = null;
    }
  } else if (!loudId) next.candidate = null;
  if (next.current && !loudId && now - next.lastAbove > release) next.current = null;
  return next;
}

/**
 * Process 6 — Automatic active-speaker tracking.
 *   microphone_levels* → [tool_1 select] → active_speaker → [tool_1 modify] → camera_7 → [tool_1 translate] → view_6
 */
export class ActiveSpeakerTracking {
  enabled = false;
  threshold = 0.3;
  cameraId = 'cam_meeting';
  /** microphone_levels — one per participant */
  levels: number[] = [0, 0, 0, 0];
  activeSpeaker: ActiveSpeaker | null = null;
  /** index of the participant whose level comes from the real microphone (-1 = none) */
  realMicFor = -1;
  private analyser: AnalyserNode | null = null;
  private buf: Float32Array<ArrayBuffer> | null = null;
  private sel: SpeakerSelectorState = { current: null, candidate: null, candidateSince: 0, lastAbove: 0 };

  constructor(private app: App) {}

  async useRealMicrophone(index: number) {
    if (index < 0) {
      this.realMicFor = -1;
      return;
    }
    if (!this.analyser) {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const ctx = new AudioContext();
      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 1024;
      ctx.createMediaStreamSource(stream).connect(this.analyser);
      this.buf = new Float32Array(this.analyser.fftSize);
    }
    this.realMicFor = index;
  }

  private micLevel() {
    if (!this.analyser || !this.buf) return 0;
    this.analyser.getFloatTimeDomainData(this.buf);
    let sum = 0;
    for (const v of this.buf) sum += v * v;
    return Math.min(1, Math.sqrt(sum / this.buf.length) * 6);
  }

  update() {
    const world = this.app.world;
    this.levels = world.simulatedLevels.slice();
    if (this.realMicFor >= 0) this.levels[this.realMicFor] = this.micLevel();
    const now = performance.now() / 1000;
    if (this.enabled) {
      const prev = this.sel.current;
      this.sel = selectActiveSpeaker(this.levels, world.participantIds, this.threshold, now, this.sel);
      const cur = this.sel.current;
      this.activeSpeaker = cur ? { participantId: cur, level: this.levels[world.participantIds.indexOf(cur)] } : null;
      if (cur && cur !== prev) {
        const name = world.objects.get(cur)?.info.name ?? cur;
        this.app.log(6, 'tool_1 select → active_speaker', name);
        // [tool_1 modify] → camera_7
        this.app.cameras.get(this.cameraId)?.setTarget(cur, 'speaker');
        this.app.log(6, 'tool_1 modify → camera_7', `${this.app.cameras.get(this.cameraId)?.record.name} → ${name}`);
      }
    } else this.activeSpeaker = null;
    world.showSpeaking(this.levels, this.activeSpeaker?.participantId ?? null);
  }
}
