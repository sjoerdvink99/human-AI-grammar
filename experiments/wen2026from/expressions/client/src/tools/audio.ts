// [tool_1 translate] soundscape_1 → soundwave_1: decode the WAV, normalise, make it loop
// seamlessly (equal-power crossfade of tail into head) and compute waveform peaks for display.

export interface Soundwave {
  buffer: AudioBuffer;
  peaks: Float32Array; // 0..1 per display column
}

let ctx: AudioContext | undefined;
export function audioContext(): AudioContext {
  ctx ??= new AudioContext();
  return ctx;
}

function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

export async function toSoundwave(wavBase64: string, crossfadeSeconds = 2, columns = 600): Promise<Soundwave> {
  const ac = audioContext();
  const decoded = await ac.decodeAudioData(base64ToArrayBuffer(wavBase64));
  const fade = Math.min(Math.floor(crossfadeSeconds * decoded.sampleRate), Math.floor(decoded.length / 4));
  const length = decoded.length - fade;
  const out = ac.createBuffer(decoded.numberOfChannels, length, decoded.sampleRate);
  let peak = 1e-6;
  for (let c = 0; c < decoded.numberOfChannels; c++) {
    const src = decoded.getChannelData(c);
    const dst = out.getChannelData(c);
    for (let i = 0; i < length; i++) dst[i] = src[i];
    // Blend the cut-off tail into the head so the end flows into the start.
    for (let i = 0; i < fade; i++) {
      const t = i / fade;
      dst[i] = src[length + i] * Math.cos((t * Math.PI) / 2) + src[i] * Math.sin((t * Math.PI) / 2);
    }
    for (let i = 0; i < length; i++) peak = Math.max(peak, Math.abs(dst[i]));
  }
  const g = 0.9 / peak;
  const peaks = new Float32Array(columns);
  const per = Math.max(1, Math.floor(length / columns));
  for (let c = 0; c < out.numberOfChannels; c++) {
    const d = out.getChannelData(c);
    for (let i = 0; i < length; i++) {
      d[i] *= g;
      const col = Math.min(columns - 1, Math.floor(i / per));
      peaks[col] = Math.max(peaks[col], Math.abs(d[i]));
    }
  }
  return { buffer: out, peaks };
}

export function drawWaveform(canvas: HTMLCanvasElement, peaks: Float32Array, color = '#7dd3c0') {
  const g = canvas.getContext('2d')!;
  const { width: w, height: h } = canvas;
  g.clearRect(0, 0, w, h);
  g.fillStyle = color;
  const bw = w / peaks.length;
  for (let i = 0; i < peaks.length; i++) {
    const ph = Math.max(1, peaks[i] * h * 0.95);
    g.fillRect(i * bw, (h - ph) / 2, Math.max(1, bw - 0.5), ph);
  }
}
