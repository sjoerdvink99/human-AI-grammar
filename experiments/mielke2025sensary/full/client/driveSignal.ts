// Process 6, tool_2 translate: vibration_pattern_1 → drive_signal_1
// The external PC encodes the pulse pattern as an (inaudible) audio signal: a high-frequency carrier
// gated on for each pulse. The sound card output drives the wristband amplifier. In this web build
// the browser's audio output plays the role of the PC sound card.
import type { VibrationPattern } from '../shared/types';

export const CARRIER_HZ = { inaudible: 19000, audible: 200 };

export class DriveSignal {
  private ctx: AudioContext | null = null;
  private osc: OscillatorNode | null = null;
  private gain: GainNode | null = null;
  private pattern: VibrationPattern | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  audible = false;
  /** Envelope events of the drive signal; tool_4 (wristband) executes on these. */
  onPulse: (ms: number) => void = () => {};

  /** Must be called from a user gesture (browser autoplay policy). */
  async enableAudio() {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.osc = this.ctx.createOscillator();
      this.gain = this.ctx.createGain();
      this.gain.gain.value = 0;
      this.osc.frequency.value = this.carrier();
      this.osc.connect(this.gain).connect(this.ctx.destination);
      this.osc.start();
    }
    await this.ctx.resume();
  }

  get audioEnabled() { return !!this.ctx && this.ctx.state === 'running'; }

  setAudible(audible: boolean) {
    this.audible = audible;
    if (this.osc && this.ctx) this.osc.frequency.setValueAtTime(this.carrier(), this.ctx.currentTime);
  }

  private carrier() { return this.audible ? CARRIER_HZ.audible : CARRIER_HZ.inaudible; }

  /** Update the pattern; the running pulse train picks it up at the next group. */
  setPattern(p: VibrationPattern | null) {
    this.pattern = p;
    if (!this.timer) this.loop();
  }

  private pulse(atMs: number, ms: number) {
    setTimeout(() => this.onPulse(ms), atMs);
    if (!this.ctx || !this.gain) return;
    const t0 = this.ctx.currentTime + atMs / 1000;
    const g = this.gain.gain;
    g.setValueAtTime(0, t0);
    g.linearRampToValueAtTime(this.audible ? 0.25 : 0.6, t0 + 0.005);
    g.setValueAtTime(this.audible ? 0.25 : 0.6, t0 + ms / 1000 - 0.005);
    g.linearRampToValueAtTime(0, t0 + ms / 1000);
  }

  private loop = () => {
    const p = this.pattern;
    if (!p || p.kind === 'none') {
      this.timer = setTimeout(this.loop, 60);
      return;
    }
    this.pulse(0, p.pulseMs);
    let groupMs = p.pulseMs;
    if (p.kind === 'double') {
      this.pulse(p.pulseMs + p.gapMs, p.pulseMs);
      groupMs += p.gapMs + p.pulseMs;
    }
    this.timer = setTimeout(this.loop, groupMs + p.pauseMs);
  };

  stop() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
