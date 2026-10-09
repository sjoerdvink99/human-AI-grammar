// process 1: [tool decompose] r1 (video file) -> r2* (frames) + r3* (audio clips). Runs in the browser.
import type { AudioClip, AudioFeatures, Frame } from '../../../shared/types';

export interface DecomposedFrame extends Omit<Frame, 'url'> { jpeg: string }
export interface DecomposedClip extends Omit<AudioClip, 'url'> { wav: string }
export interface Decomposed {
  duration: number; width: number; height: number; fps: number;
  frames: DecomposedFrame[]; clips: DecomposedClip[];
}

const AUDIO_RATE = 16000;

function loadVideo(url: string): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const v = document.createElement('video');
    v.preload = 'auto'; v.muted = true; v.src = url; v.crossOrigin = 'anonymous';
    v.onloadeddata = async () => {
      // recorded WebM files often lack a duration header: seek far to force the browser to compute it
      if (!isFinite(v.duration)) {
        await new Promise<void>((r) => { v.ondurationchange = () => isFinite(v.duration) && r(); v.currentTime = 1e9; });
        v.ondurationchange = null;
      }
      resolve(v);
    };
    v.onerror = () => reject(new Error('This browser cannot decode the video file.'));
  });
}

function seek(v: HTMLVideoElement, t: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => { v.removeEventListener('seeked', done); resolve(); };
    v.addEventListener('seeked', done);
    v.currentTime = t;
  });
}

const toBase64 = async (blob: Blob) => {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
};

export function signatureOf(ctx: CanvasRenderingContext2D, w: number, h: number): number[] {
  const sw = 16, sh = 9, out: number[] = [];
  const data = ctx.getImageData(0, 0, w, h).data;
  for (let gy = 0; gy < sh; gy++) for (let gx = 0; gx < sw; gx++) {
    let s = 0, n = 0;
    for (let y = Math.floor((gy * h) / sh); y < Math.floor(((gy + 1) * h) / sh); y += 4)
      for (let x = Math.floor((gx * w) / sw); x < Math.floor(((gx + 1) * w) / sw); x += 4) {
        const i = (y * w + x) * 4;
        s += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]; n++;
      }
    out.push(Math.round(n ? s / n : 0));
  }
  return out;
}

export function audioFeatures(samples: Float32Array): AudioFeatures {
  if (!samples.length) return { rms: 0, zcr: 0, peak: 0, speechLikely: false };
  let sq = 0, peak = 0, zc = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    sq += s * s; peak = Math.max(peak, Math.abs(s));
    if (i && (s >= 0) !== (samples[i - 1] >= 0)) zc++;
  }
  const rms = Math.sqrt(sq / samples.length);
  const zcr = zc / samples.length;
  // heuristic: voiced speech at 16 kHz has moderate energy and zcr roughly 0.02–0.25
  return { rms, zcr, peak, speechLikely: rms > 0.015 && zcr > 0.02 && zcr < 0.25 };
}

export function encodeWav(samples: Float32Array, rate: number): Blob {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buf);
  const w = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  w(36, 'data'); v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 0x7fff, true);
  return new Blob([buf], { type: 'audio/wav' });
}

async function decodeAudio(file: File, duration: number): Promise<Float32Array> {
  try {
    const ctx = new AudioContext();
    const decoded = await ctx.decodeAudioData(await file.arrayBuffer());
    ctx.close();
    const off = new OfflineAudioContext(1, Math.ceil(decoded.duration * AUDIO_RATE), AUDIO_RATE);
    const src = off.createBufferSource();
    src.buffer = decoded; src.connect(off.destination); src.start();
    return (await off.startRendering()).getChannelData(0);
  } catch {
    return new Float32Array(Math.ceil(duration * AUDIO_RATE)); // no audio track: silence
  }
}

export async function decompose(file: File, fps: number, maxFrames: number,
  onProgress: (msg: string, frac: number) => void): Promise<Decomposed> {
  const url = URL.createObjectURL(file);
  const video = await loadVideo(url);
  const duration = video.duration;
  if (!isFinite(duration) || duration <= 0) throw new Error('Could not read video duration.');
  const effFps = Math.min(fps, maxFrames / duration);
  const n = Math.max(1, Math.floor(duration * effFps));
  const scale = Math.min(1, 960 / video.videoWidth);
  const w = Math.round(video.videoWidth * scale), h = Math.round(video.videoHeight * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;

  const frames: DecomposedFrame[] = [];
  for (let i = 0; i < n; i++) {
    const t = Math.min(duration - 0.01, i / effFps);
    await seek(video, t);
    ctx.drawImage(video, 0, 0, w, h);
    const blob: Blob = await new Promise((r) => canvas.toBlob((b) => r(b!), 'image/jpeg', 0.85));
    frames.push({ index: i, time: t, signature: signatureOf(ctx, w, h), jpeg: await toBase64(blob) });
    onProgress(`Extracting frame ${i + 1}/${n}`, (i + 1) / n * 0.7);
  }

  onProgress('Decoding audio', 0.75);
  const audio = await decodeAudio(file, duration);
  const clips: DecomposedClip[] = [];
  for (let i = 0; i < n; i++) {
    const start = i / effFps, end = Math.min(duration, (i + 1) / effFps);
    const seg = audio.subarray(Math.floor(start * AUDIO_RATE), Math.floor(end * AUDIO_RATE));
    clips.push({ index: i, start, end, features: audioFeatures(seg), wav: await toBase64(encodeWav(seg, AUDIO_RATE)) });
  }
  onProgress('Done', 1);
  URL.revokeObjectURL(url);
  return { duration, width: video.videoWidth, height: video.videoHeight, fps: effFps, frames, clips };
}
