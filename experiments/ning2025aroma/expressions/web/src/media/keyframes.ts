// tool_2 extract: choose visually distinct keyframes from the recipe video by frame differencing.

function seek(video: HTMLVideoElement, t: number) {
  return new Promise<void>((resolve) => {
    const done = () => { video.removeEventListener('seeked', done); resolve(); };
    video.addEventListener('seeked', done);
    video.currentTime = t;
  });
}

export interface KeyframeExtraction {
  times: number[];
  frames: Blob[];
  duration: number;
}

export async function extractKeyframes(
  file: File,
  onProgress: (done: number, total: number, phase: string) => void,
  opts = { minGap: 4, maxGap: 30, maxFrames: 32, width: 640 },
): Promise<KeyframeExtraction> {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.preload = 'auto';
  video.src = url;
  await new Promise<void>((res, rej) => {
    video.onloadeddata = () => res();
    video.onerror = () => rej(new Error('This browser cannot decode the video'));
  });
  // MediaRecorder-made WebM files report an infinite duration until the end has been seeked to
  if (!Number.isFinite(video.duration)) {
    await new Promise<void>((res) => {
      video.addEventListener('durationchange', function f() {
        if (Number.isFinite(video.duration)) { video.removeEventListener('durationchange', f); res(); }
      });
      video.currentTime = 1e7;
    });
  }
  const duration = video.duration;
  const small = document.createElement('canvas');
  small.width = 48; small.height = 27;
  const sctx = small.getContext('2d', { willReadFrequently: true })!;

  // pass 1: difference between consecutive low-resolution samples
  const step = Math.max(1, duration / 300);
  const samples: { t: number; diff: number }[] = [];
  let prev: Uint8ClampedArray | null = null;
  const total = Math.floor(duration / step);
  for (let i = 0; i <= total; i++) {
    const t = Math.min(duration - 0.05, i * step);
    await seek(video, t);
    sctx.drawImage(video, 0, 0, small.width, small.height);
    const px = sctx.getImageData(0, 0, small.width, small.height).data;
    let diff = 0;
    if (prev) for (let k = 0; k < px.length; k += 4) diff += Math.abs(px[k] - prev[k]) + Math.abs(px[k + 1] - prev[k + 1]) + Math.abs(px[k + 2] - prev[k + 2]);
    samples.push({ t, diff: prev ? diff / (px.length * 0.75) : 0 });
    prev = px;
    onProgress(i + 1, total + 1, 'Scanning video for scene changes');
  }

  // select: start frame, then largest changes respecting minGap, then fill gaps over maxGap
  const cap = Math.min(opts.maxFrames, Math.max(2, Math.ceil(duration / 8)));
  const chosen: number[] = [0];
  for (const s of [...samples].sort((a, b) => b.diff - a.diff)) {
    if (chosen.length >= cap) break;
    if (s.diff < 4) break;
    if (chosen.every((c) => Math.abs(c - s.t) >= opts.minGap)) chosen.push(s.t);
  }
  chosen.sort((a, b) => a - b);
  for (let i = 0; i < chosen.length; i++) {
    const next = i + 1 < chosen.length ? chosen[i + 1] : duration;
    if (next - chosen[i] > opts.maxGap && chosen.length < opts.maxFrames + 16) {
      chosen.splice(i + 1, 0, chosen[i] + opts.maxGap);
    }
  }
  // show a moment slightly after the cut, when the shot has settled
  const times = chosen.map((t, i) => (i === 0 ? Math.min(0.5, duration / 2) : Math.min(duration - 0.05, t + 0.5)));

  // pass 2: capture full frames
  const big = document.createElement('canvas');
  big.width = opts.width;
  big.height = Math.round((opts.width * video.videoHeight) / video.videoWidth) || 360;
  const bctx = big.getContext('2d')!;
  const frames: Blob[] = [];
  for (let i = 0; i < times.length; i++) {
    await seek(video, times[i]);
    bctx.drawImage(video, 0, 0, big.width, big.height);
    frames.push(await new Promise<Blob>((r) => big.toBlob((b) => r(b!), 'image/jpeg', 0.82)));
    onProgress(i + 1, times.length, 'Capturing keyframes');
  }
  URL.revokeObjectURL(url);
  return { times, frames, duration };
}

/** capture one JPEG frame from a playing video element (camera_stream sampling) */
export function captureFrame(video: HTMLVideoElement, width = 768): Promise<Blob> {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = Math.round((width * video.videoHeight) / Math.max(1, video.videoWidth)) || 432;
  c.getContext('2d')!.drawImage(video, 0, 0, c.width, c.height);
  return new Promise((r) => c.toBlob((b) => r(b!), 'image/jpeg', 0.85));
}
