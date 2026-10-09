// tool_1 decompose (r1 → r5* + r6), run in the browser so no ffmpeg is needed:
// keyframes are grabbed from a <video> element onto a canvas, the soundtrack is decoded with
// Web Audio and resampled to 16 kHz mono PCM for the transcription model.

export interface Decomposed {
  duration: number;
  frames: { time: number; blob: Blob }[];
  audio: Blob | null; // Float32 little-endian PCM, 16 kHz mono
}

export const MAX_FRAMES = 24;
export const MIN_FRAME_GAP = 5; // seconds

export function frameTimes(duration: number): number[] {
  const n = Math.max(1, Math.min(MAX_FRAMES, Math.floor(duration / MIN_FRAME_GAP)));
  const step = duration / n;
  return Array.from({ length: n }, (_, i) => Math.min(duration - 0.05, step * (i + 0.5)));
}

function once(el: HTMLMediaElement, ev: string) {
  return new Promise<void>((resolve, reject) => {
    const ok = () => {
      el.removeEventListener('error', bad);
      resolve();
    };
    const bad = () => {
      el.removeEventListener(ev, ok);
      reject(new Error('the browser could not decode this video'));
    };
    el.addEventListener(ev, ok, { once: true });
    el.addEventListener('error', bad, { once: true });
  });
}

export async function decomposeVideo(file: File, onProgress: (msg: string) => void): Promise<Decomposed> {
  const url = URL.createObjectURL(file);
  try {
    const video = document.createElement('video');
    video.muted = true;
    video.preload = 'auto';
    video.src = url;
    await once(video, 'loadedmetadata');
    if (!Number.isFinite(video.duration)) {
      // Recorded WebM files often lack a duration header; seeking far forces the browser to compute it.
      video.currentTime = 1e7;
      await once(video, 'seeked');
      video.currentTime = 0;
      await once(video, 'seeked');
    }
    const duration = video.duration;
    if (!Number.isFinite(duration) || duration <= 0) throw new Error('could not read the video duration');

    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 640 / video.videoWidth);
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext('2d')!;
    const frames: Decomposed['frames'] = [];
    const times = frameTimes(duration);
    for (const [i, t] of times.entries()) {
      onProgress(`Extracting keyframe ${i + 1}/${times.length}`);
      video.currentTime = t;
      await once(video, 'seeked');
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob>((res) => canvas.toBlob((b) => res(b!), 'image/jpeg', 0.8));
      frames.push({ time: t, blob });
    }

    onProgress('Decoding audio track');
    let audio: Blob | null = null;
    try {
      const buf = await file.arrayBuffer();
      const ac = new AudioContext();
      const decoded = await ac.decodeAudioData(buf);
      await ac.close();
      const off = new OfflineAudioContext(1, Math.ceil(decoded.duration * 16000), 16000);
      const src = off.createBufferSource();
      src.buffer = decoded;
      src.connect(off.destination);
      src.start();
      const rendered = await off.startRendering();
      audio = new Blob([rendered.getChannelData(0).buffer as ArrayBuffer], { type: 'application/octet-stream' });
    } catch {
      audio = null; // video without an audio track, or a codec the browser cannot decode
    }
    return { duration, frames, audio };
  } finally {
    URL.revokeObjectURL(url);
  }
}
