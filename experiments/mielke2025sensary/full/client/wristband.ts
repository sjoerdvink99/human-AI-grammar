// Process 6, tool_4 execute: drive_signal_1 → wrist_vibration_1
// Simulated vibrotactile wristband: the on-screen band buzzes for each pulse of the drive signal,
// and devices that support the Vibration API vibrate as well.
import type { VibrationPattern } from '../shared/types';

export class Wristband {
  private offTimer: ReturnType<typeof setTimeout> | null = null;
  pulses = 0;

  constructor(private band: HTMLElement, private text: HTMLElement) {}

  pulse(ms: number) {
    this.pulses++;
    this.band.classList.add('buzz');
    if (this.offTimer) clearTimeout(this.offTimer);
    this.offTimer = setTimeout(() => this.band.classList.remove('buzz'), ms);
    try { navigator.vibrate?.(ms); } catch { /* not supported */ }
  }

  describe(p: VibrationPattern | null, enabled: boolean) {
    if (!enabled) this.text.textContent = 'Vibrotactile feedback off';
    else if (!p || p.kind === 'none') this.text.textContent = 'No vibration (force near target)';
    else if (p.kind === 'double') this.text.textContent = `Double pulses — too little force (pause ${p.pauseMs} ms)`;
    else this.text.textContent = `Single pulses — too much force (pause ${p.pauseMs} ms)`;
  }
}
