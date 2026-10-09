// @ts-check
/**
 * Process 6 — wrist vibration.
 *  (force_2 + force_deviation_1)
 *  -> [tool_2 translate] translateVibrationPattern -> vibration_pattern_1
 *  -> [tool_2 translate] translateDriveSignal      -> drive_signal_1 (audio)
 *  -> [tool_4 execute]   executeWristVibration      -> wrist_vibration_1
 * Encoding: inside the tolerance band nothing; too little force → pulsed
 * low-frequency buzz whose pulse rate rises with the deficit; too much force →
 * continuous higher-frequency buzz whose amplitude rises with the excess.
 */

/** @typedef {import('./state.js').VibrationPattern} VibrationPattern */

export const VIBRATION = { lowCarrierHz: 150, highCarrierHz: 250, fullScaleN: 10 };

/**
 * [tool_2 translate] force_2 + force_deviation_1 -> vibration_pattern_1
 * @param {number} force force_2 (N); no contact (< 0.5 N) gives no vibration
 * @param {number} deviation force_deviation_1 (N)
 * @param {number} tol tolerance band (N)
 * @returns {VibrationPattern}
 */
export function translateVibrationPattern(force, deviation, tol) {
  const mag = Math.abs(deviation);
  if (mag <= tol || force < 0.5) return { kind: 'none', carrierHz: 0, pulseHz: 0, amplitude: 0 };
  const norm = Math.min(1, (mag - tol) / VIBRATION.fullScaleN);
  if (deviation < 0) {
    return { kind: 'pulse', carrierHz: VIBRATION.lowCarrierHz, pulseHz: 2 + 6 * norm, amplitude: 0.5 + 0.3 * norm };
  }
  return { kind: 'continuous', carrierHz: VIBRATION.highCarrierHz, pulseHz: 0, amplitude: 0.4 + 0.6 * norm };
}

/**
 * [tool_2 translate] vibration_pattern_1 -> drive_signal_1
 * The drive signal is an audio waveform: carrier × envelope. This returns the
 * envelope gain at time t (what is sent to the audio graph) and a function that
 * samples the waveform (for plotting).
 * @param {VibrationPattern} p
 * @param {number} t seconds
 */
export function translateDriveSignal(p, t) {
  const envelopeAt = (/** @type {number} */ tt) =>
    p.kind === 'none' ? 0 : p.kind === 'pulse' ? (((tt * p.pulseHz) % 1) < 0.5 ? p.amplitude : 0) : p.amplitude;
  return {
    gain: envelopeAt(t),
    carrierHz: p.carrierHz,
    /** @param {number} tt */
    sample: (tt) => envelopeAt(tt) * Math.sin(2 * Math.PI * p.carrierHz * tt),
  };
}

/** WebAudio output standing in for the wrist actuator amplifier. */
export class WristActuator {
  constructor() {
    /** @type {AudioContext|null} */
    this.ctx = null;
    /** @type {OscillatorNode|null} */
    this.osc = null;
    /** @type {GainNode|null} */
    this.gain = null;
    this.lastVibrateKind = 'none';
  }

  /** Must be called from a user gesture (browser autoplay policy). */
  async enable() {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.osc = this.ctx.createOscillator();
      this.gain = this.ctx.createGain();
      this.gain.gain.value = 0;
      this.osc.connect(this.gain).connect(this.ctx.destination);
      this.osc.start();
    }
    await this.ctx.resume();
  }

  async disable() {
    if (this.ctx) await this.ctx.suspend();
  }

  get enabled() {
    return !!this.ctx && this.ctx.state === 'running';
  }
}

/**
 * [tool_4 execute] drive_signal_1 -> wrist_vibration_1
 * Drives the actuator (audio output; navigator.vibrate where available) and
 * returns the resulting vibration amplitude.
 * @param {{gain:number, carrierHz:number}} drive
 * @param {VibrationPattern} pattern
 * @param {WristActuator} actuator
 * @returns {number} wrist_vibration_1 amplitude 0..1
 */
export function executeWristVibration(drive, pattern, actuator) {
  if (actuator.enabled && actuator.ctx && actuator.osc && actuator.gain) {
    const now = actuator.ctx.currentTime;
    if (drive.carrierHz > 0) actuator.osc.frequency.setTargetAtTime(drive.carrierHz, now, 0.005);
    actuator.gain.gain.setTargetAtTime(drive.gain * 0.25, now, 0.004);
  }
  if (actuator.enabled && typeof navigator !== 'undefined' && 'vibrate' in navigator && pattern.kind !== actuator.lastVibrateKind) {
    try {
      if (pattern.kind === 'none') navigator.vibrate(0);
      else if (pattern.kind === 'continuous') navigator.vibrate(10000);
      else {
        const period = 1000 / pattern.pulseHz;
        navigator.vibrate(Array.from({ length: 40 }, () => Math.round(period / 2)));
      }
    } catch {
      /* vibration not permitted */
    }
    actuator.lastVibrateKind = pattern.kind;
  }
  return drive.gain;
}
