// P6 tool_4 execute: r18 (audio pulse train) → r19 (haptic vibration).
// Each audio pulse is converted to a vibration pulse of the same length; intensity is encoded by duration
// because the Vibration API has no amplitude control. Where navigator.vibrate is unavailable (desktop browsers),
// the on-screen indicator is the actuator.
import type { R18Audio, R19Haptic } from '../state';

export function audioToHaptic(r18: R18Audio): R19Haptic {
  // scale pulse length with gain (0.15…0.5 → ~0.4…1.0 of the audio pulse) but keep it perceptible (≥ 20 ms)
  const on = Math.max(20, Math.round(r18.pulseMs * Math.min(1, r18.gain * 2)));
  return [on];
}

export class HapticActuator {
  readonly hasDevice = typeof navigator !== 'undefined' && 'vibrate' in navigator;
  last: R19Haptic | null = null;

  constructor(private indicator: HTMLElement | null) {}

  execute(r18: R18Audio): R19Haptic {
    const r19 = audioToHaptic(r18);
    this.last = r19;
    if (this.hasDevice) navigator.vibrate(r19);
    if (this.indicator) {
      const el = this.indicator;
      el.style.setProperty('--buzz-ms', `${r19[0]}ms`);
      el.classList.remove('buzz');
      void el.offsetWidth; // restart the animation
      el.classList.add('buzz');
    }
    return r19;
  }
}
