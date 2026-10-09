import type { Track } from '../types';

let ctx: AudioContext | null = null;
export function audioCtx(): AudioContext {
  if (!ctx) ctx = new AudioContext();
  return ctx;
}

export function toBuffer(track: Track): AudioBuffer {
  const c = audioCtx();
  const b = c.createBuffer(1, track.samples.length, track.sampleRate);
  b.copyToChannel(track.samples as Float32Array<ArrayBuffer>, 0);
  return b;
}

export interface Mix {
  voice: number; // guide voice gain 0..1
  instrument: number;
}

/**
 * tool_2 execute (reference_playback): plays voice + instrument stems in sync with the muted video.
 * Video stays the visual clock; stems are scheduled on the AudioContext.
 */
export class Player {
  private voiceBuf: AudioBuffer;
  private instBuf: AudioBuffer;
  private sources: AudioBufferSourceNode[] = [];
  private voiceGain: GainNode;
  private instGain: GainNode;
  private startedAt = 0;
  private offset = 0;
  private stopTimer: number | null = null;
  playing = false;
  onEnd?: () => void;

  constructor(voice: Track, instrument: Track, private video: HTMLVideoElement | null) {
    const c = audioCtx();
    this.voiceBuf = toBuffer(voice);
    this.instBuf = toBuffer(instrument);
    this.voiceGain = c.createGain();
    this.instGain = c.createGain();
    this.voiceGain.connect(c.destination);
    this.instGain.connect(c.destination);
  }

  setVideo(v: HTMLVideoElement | null) { this.video = v; }

  setMix(m: Mix) {
    this.voiceGain.gain.value = m.voice;
    this.instGain.gain.value = m.instrument;
  }

  /** Current song time in seconds. */
  time(): number {
    if (!this.playing) return this.offset;
    return this.offset + (audioCtx().currentTime - this.startedAt);
  }

  /** Play from `from` to `to` (seconds). Returns the AudioContext time at which playback starts. */
  async play(from: number, to?: number): Promise<number> {
    this.stop();
    const c = audioCtx();
    if (c.state === 'suspended') await c.resume();
    const when = c.currentTime + 0.05;
    const dur = to !== undefined ? Math.max(0, to - from) : undefined;
    for (const [buf, gain] of [[this.voiceBuf, this.voiceGain], [this.instBuf, this.instGain]] as const) {
      const s = c.createBufferSource();
      s.buffer = buf;
      s.connect(gain);
      s.start(when, Math.max(0, from), dur);
      this.sources.push(s);
    }
    this.startedAt = when;
    this.offset = from;
    this.playing = true;
    if (this.video) {
      this.video.muted = true;
      this.video.currentTime = Math.max(0, from);
      this.video.play().catch(() => undefined);
    }
    const total = dur ?? this.voiceBuf.duration - from;
    this.stopTimer = window.setTimeout(() => { this.stop(); this.onEnd?.(); }, (total + 0.05) * 1000);
    return when;
  }

  stop() {
    if (this.playing) this.offset = this.time();
    for (const s of this.sources) { try { s.stop(); } catch { /* already stopped */ } }
    this.sources = [];
    this.playing = false;
    if (this.stopTimer) { clearTimeout(this.stopTimer); this.stopTimer = null; }
    this.video?.pause();
  }

  seek(t: number) {
    this.stop();
    this.offset = t;
    if (this.video) this.video.currentTime = t;
  }
}

export async function playTrack(track: Track, from = 0, to?: number): Promise<() => void> {
  const c = audioCtx();
  if (c.state === 'suspended') await c.resume();
  const s = c.createBufferSource();
  s.buffer = toBuffer(track);
  s.connect(c.destination);
  s.start(c.currentTime + 0.02, from, to !== undefined ? to - from : undefined);
  return () => { try { s.stop(); } catch { /* noop */ } };
}
