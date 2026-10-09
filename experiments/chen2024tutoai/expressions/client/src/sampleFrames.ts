// Samples JPEG frames from a local video file in the browser (no ffmpeg needed on the server).
export interface Sampled {
  duration: number;
  width: number;
  height: number;
  frames: { t: number; blob: Blob }[];
}

export async function sampleFrames(file: File, onProgress: (done: number, total: number) => void, maxFrames = 60): Promise<Sampled> {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.preload = 'auto';
  video.src = url;
  await new Promise<void>((res, rej) => {
    video.onloadedmetadata = () => res();
    video.onerror = () => rej(new Error('This browser cannot decode the video file.'));
  });
  let duration = video.duration;
  if (!Number.isFinite(duration)) {
    // Some recordings (e.g. MediaRecorder webm) report Infinity until the end is reached.
    video.currentTime = 1e9;
    await new Promise((r) => (video.ontimeupdate = r));
    duration = video.duration;
    video.ontimeupdate = null;
  }
  const width = video.videoWidth;
  const height = video.videoHeight;
  const interval = Math.max(1, duration / maxFrames);
  const times: number[] = [];
  for (let t = Math.min(0.5, duration / 2); t < duration; t += interval) times.push(Math.round(t * 10) / 10);

  const scale = Math.min(1, 640 / width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext('2d')!;
  const frames: Sampled['frames'] = [];
  for (const [i, t] of times.entries()) {
    await new Promise<void>((res) => {
      video.onseeked = () => res();
      video.currentTime = t;
    });
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob>((res) => canvas.toBlob((b) => res(b!), 'image/jpeg', 0.82));
    frames.push({ t, blob });
    onProgress(i + 1, times.length);
  }
  URL.revokeObjectURL(url);
  return { duration, width, height, frames };
}
