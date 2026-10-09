// tool decompose (process 1): video_1 -> frames_1* + audio_clips_1*, done in the browser.
import type { AudioClip, FrameRef, VideoMeta } from '../../../shared/types';
import { GRAY_H, GRAY_W } from '../../../shared/tools/propagate';
import { audioFeatures, rms, spectrogram } from '../../../shared/tools/audio';

export const AUDIO_RATE = 16000;
export const CLIP_SECONDS = 1; // audio_clip window centred on each frame

export interface Decomposed {
  video: Omit<VideoMeta, 'id' | 'url'>;
  frames: Omit<FrameRef, 'url'>[];
  audioClips: Omit<AudioClip, 'spectrogramUrl'>[];
  frameBlobs: Blob[];
  spectrogramBlobs: Blob[];
}

export async function decomposeVideo(
  file: File, fps: number, maxFrames: number, onProgress: (msg: string, frac: number) => void,
): Promise<Decomposed> {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.preload = 'auto';
  video.src = url;
  await new Promise<void>((res, rej) => {
    video.onloadedmetadata = () => res();
    video.onerror = () => rej(new Error('This browser cannot decode the video.'));
  });
  if (!Number.isFinite(video.duration)) {
    // Recorded WebM files often lack a duration header; seeking far forces the browser to compute it.
    await seek(video, 1e9);
    await seek(video, 0);
  }
  const duration = video.duration;
  if (!Number.isFinite(duration) || duration <= 0) throw new Error('Could not determine the video duration.');
  const effFps = Math.min(fps, maxFrames / duration);
  const count = Math.max(1, Math.floor(duration * effFps));
  const scale = Math.min(1, 640 / video.videoWidth);
  const W = Math.round(video.videoWidth * scale);
  const H = Math.round(video.videoHeight * scale);
  const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H });
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const small = Object.assign(document.createElement('canvas'), { width: GRAY_W, height: GRAY_H });
  const sctx = small.getContext('2d', { willReadFrequently: true })!;

  // Audio first so a failing decode is reported early.
  onProgress('Decoding audio…', 0);
  let samples = new Float32Array(Math.ceil(duration * AUDIO_RATE));
  try {
    const ac = new AudioContext({ sampleRate: AUDIO_RATE });
    const buf = await ac.decodeAudioData(await file.arrayBuffer());
    const ch0 = buf.getChannelData(0);
    if (buf.numberOfChannels > 1) {
      const ch1 = buf.getChannelData(1);
      samples = new Float32Array(ch0.length).map((_, i) => (ch0[i] + ch1[i]) / 2);
    } else samples = ch0.slice();
    await ac.close();
  } catch {
    console.warn('No decodable audio track; using silence.');
  }

  const frames: Decomposed['frames'] = [];
  const frameBlobs: Blob[] = [];
  const audioClips: Decomposed['audioClips'] = [];
  const spectrogramBlobs: Blob[] = [];
  let prevSegRms = 0;
  for (let i = 0; i < count; i++) {
    const t = Math.min(duration - 0.01, (i + 0.5) / effFps);
    onProgress(`Extracting frame ${i + 1}/${count}`, i / count);
    await seek(video, t);
    ctx.drawImage(video, 0, 0, W, H);
    frameBlobs.push(await new Promise<Blob>((r) => canvas.toBlob((b) => r(b!), 'image/jpeg', 0.85)));
    sctx.drawImage(video, 0, 0, GRAY_W, GRAY_H);
    const px = sctx.getImageData(0, 0, GRAY_W, GRAY_H).data;
    const gray: number[] = [];
    for (let k = 0; k < px.length; k += 4) gray.push(Math.round(0.299 * px[k] + 0.587 * px[k + 1] + 0.114 * px[k + 2]));
    frames.push({ index: i, time: t, gray });

    // audio_clip: 1 s window centred on the frame; onset measured on the frame's own segment.
    const start = Math.max(0, t - CLIP_SECONDS / 2);
    const end = Math.min(duration, t + CLIP_SECONDS / 2);
    const clip = samples.subarray(Math.floor(start * AUDIO_RATE), Math.floor(end * AUDIO_RATE));
    const seg = samples.subarray(Math.floor((i / effFps) * AUDIO_RATE), Math.floor(((i + 1) / effFps) * AUDIO_RATE));
    const segRms = rms(seg);
    audioClips.push({ index: i, start, end, features: audioFeatures(clip, AUDIO_RATE, prevSegRms, segRms) });
    prevSegRms = segRms;
    spectrogramBlobs.push(await renderSpectrogram(clip));
  }
  URL.revokeObjectURL(url);
  return {
    video: { name: file.name, duration, width: W, height: H, fps: effFps, frameCount: count },
    frames, audioClips, frameBlobs, spectrogramBlobs,
  };
}

function seek(video: HTMLVideoElement, t: number) {
  return new Promise<void>((res) => {
    const done = () => { video.removeEventListener('seeked', done); res(); };
    video.addEventListener('seeked', done);
    video.currentTime = t;
  });
}

/** Spectrogram image (time → x, 0–8 kHz → y, log energy → brightness) given to the audio tagging model. */
export async function renderSpectrogram(clip: Float32Array): Promise<Blob> {
  const cols = spectrogram(clip.length >= 512 ? clip : padTo(clip, 512));
  const bins = 256;
  const c = Object.assign(document.createElement('canvas'), { width: Math.max(1, cols.length) * 3, height: bins });
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(c.width, bins);
  for (let x = 0; x < c.width; x++) {
    const col = cols[Math.floor(x / 3)];
    for (let y = 0; y < bins; y++) {
      const v = col ? Math.log10(1 + col[bins - 1 - y] * 50) / 2.5 : 0;
      const [r, g, b] = heat(Math.min(1, Math.max(0, v)));
      const o = (y * c.width + x) * 4;
      img.data[o] = r; img.data[o + 1] = g; img.data[o + 2] = b; img.data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return new Promise((r) => c.toBlob((b) => r(b!), 'image/png'));
}

const padTo = (a: Float32Array, n: number) => { const o = new Float32Array(n); o.set(a); return o; };
function heat(v: number): [number, number, number] {
  return [Math.round(255 * Math.min(1, v * 2)), Math.round(255 * Math.max(0, Math.min(1, v * 2 - 0.5))), Math.round(255 * Math.max(0, v * 2 - 1))];
}
