// Process 1, [tool decompose]: video_1 -> frames_1* + audio_clips_1*
// Runs in the browser: <video> + canvas for frames, WebAudio for the sound track.
import { audioFeatures, spectrogram } from './shared/tools.js';

export const GRAY_W = 160;
const FRAME_W = 640;
const CLIP_SECONDS = 1.0;

export async function decomposeVideo(file, { fps = 2, maxFrames = 300, onProgress = () => {} } = {}) {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true; video.preload = 'auto'; video.src = url; video.playsInline = true;
  await new Promise((ok, err) => { video.onloadeddata = ok; video.onerror = () => err(new Error('Cannot decode this video in the browser')); });
  let duration = video.duration;
  if (!Number.isFinite(duration)) { // e.g. MediaRecorder WebM without duration metadata
    await seek(video, 1e7);
    duration = video.duration;
  }
  let n = Math.max(1, Math.floor(duration * fps));
  if (n > maxFrames) { fps = maxFrames / duration; n = maxFrames; }
  const W = Math.min(FRAME_W, video.videoWidth), H = Math.round((W * video.videoHeight) / video.videoWidth);
  const gh = Math.round((GRAY_W * H) / W);
  const c = Object.assign(document.createElement('canvas'), { width: W, height: H });
  const g = Object.assign(document.createElement('canvas'), { width: GRAY_W, height: gh });
  const ctx = c.getContext('2d'), gctx = g.getContext('2d', { willReadFrequently: true });

  const frames = [];
  for (let i = 0; i < n; i++) {
    const time = Math.min(duration - 0.01, (i + 0.5) / fps);
    await seek(video, time);
    ctx.drawImage(video, 0, 0, W, H);
    gctx.drawImage(video, 0, 0, GRAY_W, gh);
    const px = gctx.getImageData(0, 0, GRAY_W, gh).data;
    const gray = new Uint8Array(GRAY_W * gh);
    for (let p = 0; p < gray.length; p++) gray[p] = (px[p * 4] * 0.299 + px[p * 4 + 1] * 0.587 + px[p * 4 + 2] * 0.114) | 0;
    const dataUrl = c.toDataURL('image/jpeg', 0.85);
    const img = new Image(); img.src = dataUrl;
    frames.push({ index: i, time, dataUrl, img, gray, gw: GRAY_W, gh });
    onProgress(`Extracting frames ${i + 1}/${n}`);
  }

  onProgress('Decoding audio…');
  let mono = null, sampleRate = 16000;
  try {
    const ac = new (window.AudioContext || window.webkitAudioContext)();
    const buf = await ac.decodeAudioData(await file.arrayBuffer());
    sampleRate = buf.sampleRate;
    mono = new Float32Array(buf.length);
    for (let ch = 0; ch < buf.numberOfChannels; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < d.length; i++) mono[i] += d[i] / buf.numberOfChannels;
    }
    ac.close();
  } catch (e) {
    console.warn('No decodable audio track', e);
  }
  const audioClips = frames.map((f) => {
    const half = Math.round((CLIP_SECONDS / 2) * sampleRate);
    const mid = Math.round(f.time * sampleRate);
    const samples = mono ? mono.slice(Math.max(0, mid - half), Math.min(mono.length, mid + half)) : new Float32Array(half * 2);
    return { index: f.index, time: f.time, samples, sampleRate, features: audioFeatures(samples, sampleRate), _spec: null };
  });
  URL.revokeObjectURL(url);
  return { frames, audioClips, duration, fps, width: W, height: H, hasAudio: !!mono };
}

function seek(video, t) {
  return new Promise((ok) => {
    const done = () => { video.removeEventListener('seeked', done); requestAnimationFrame(() => ok()); };
    video.addEventListener('seeked', done);
    video.currentTime = t;
  });
}

/** Spectrogram image (PNG data URL) of an audio clip, cached on the clip. 0–8 kHz, linear. */
export function spectrogramImage(clip) {
  if (clip._spec) return clip._spec;
  const size = 1024, spec = spectrogram(clip.samples, size, 128);
  const maxBin = Math.min(size / 2, Math.round((8000 * size) / clip.sampleRate));
  const W = Math.max(1, spec.length), H = maxBin;
  const c = Object.assign(document.createElement('canvas'), { width: W, height: H });
  const ctx = c.getContext('2d'), img = ctx.createImageData(W, H);
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < H; y++) {
      const db = spec[x][H - 1 - y];
      const v = Math.max(0, Math.min(1, (db + 20) / 70)); // -20 dB .. +50 dB
      const [r, g, b] = colormap(v);
      const o = (y * W + x) * 4;
      img.data[o] = r; img.data[o + 1] = g; img.data[o + 2] = b; img.data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const out = Object.assign(document.createElement('canvas'), { width: 400, height: 200 });
  const octx = out.getContext('2d');
  octx.imageSmoothingEnabled = true;
  octx.drawImage(c, 0, 0, 400, 200);
  octx.fillStyle = '#fff'; octx.font = '11px sans-serif';
  octx.fillText('8 kHz', 4, 12); octx.fillText('0 Hz', 4, 196); octx.fillText('1 s', 380, 196);
  clip._spec = out.toDataURL('image/png');
  return clip._spec;
}
function colormap(v) {
  // dark purple -> orange -> pale yellow (magma-like)
  const stops = [[0, 0, 4], [80, 18, 123], [182, 54, 121], [251, 136, 97], [252, 253, 191]];
  const p = v * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(p)), t = p - i;
  return stops[i].map((a, k) => Math.round(a + (stops[i + 1][k] - a) * t));
}

let playCtx = null;
export function playClip(clip) {
  playCtx ||= new (window.AudioContext || window.webkitAudioContext)();
  const buf = playCtx.createBuffer(1, clip.samples.length || 1, clip.sampleRate);
  buf.copyToChannel(clip.samples, 0);
  const src = playCtx.createBufferSource();
  src.buffer = buf; src.connect(playCtx.destination); src.start();
}
