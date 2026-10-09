// r18: instruction audio — plays the pulse train described by an R18Audio record with WebAudio.
// The emitted pulse train is the signal that drives the haptic actuator (tool_4).
import type { R18Audio } from '../state';

export class AudioRenderer {
  private ctx: AudioContext | null = null;
  private timer: number | null = null;
  current: R18Audio | null = null;
  muted = false;
  onPulse: ((a: R18Audio) => void) | null = null;

  /** Update the signal; starts the pulse loop if not running. Must first be called from a user gesture. */
  play(r18: R18Audio): void {
    this.current = r18;
    if (!this.ctx) this.ctx = new AudioContext();
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    if (this.timer === null) this.loop();
  }

  stop(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.current = null;
  }

  private loop = (): void => {
    const a = this.current;
    if (!a || !this.ctx) {
      this.timer = null;
      return;
    }
    if (!this.muted) {
      const t = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = a.frequency;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(a.gain, t + 0.005);
      g.gain.setValueAtTime(a.gain, t + a.pulseMs / 1000 - 0.01);
      g.gain.linearRampToValueAtTime(0, t + a.pulseMs / 1000);
      osc.connect(g).connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + a.pulseMs / 1000 + 0.02);
    }
    this.onPulse?.(a);
    this.timer = window.setTimeout(this.loop, a.pulseMs + a.gapMs);
  };
}
