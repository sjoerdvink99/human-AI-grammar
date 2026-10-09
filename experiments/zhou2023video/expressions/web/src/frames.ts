// Keyframe sampling in the browser (deterministic conversion; no ffmpeg needed).
export interface ExtractedVideo {
  duration: number;
  width: number;
  height: number;
  frames: { time: number; dataUrl: string }[];
}

export const KEYFRAME_COUNT = 6;
const MAX_WIDTH = 512;

function once(el: HTMLVideoElement, ev: string) {
  return new Promise<void>((resolve, reject) => {
    const ok = () => { cleanup(); resolve(); };
    const bad = () => { cleanup(); reject(new Error('This browser cannot decode the video. Try MP4 (H.264) or WebM.')); };
    const cleanup = () => { el.removeEventListener(ev, ok); el.removeEventListener('error', bad); };
    el.addEventListener(ev, ok);
    el.addEventListener('error', bad);
  });
}

export async function extractKeyframes(file: File, count = KEYFRAME_COUNT): Promise<ExtractedVideo> {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.preload = 'auto';
  video.src = url;
  try {
    await once(video, 'loadeddata');
    const duration = video.duration;
    if (!Number.isFinite(duration) || duration <= 0) throw new Error('Could not read the video duration');
    const scale = Math.min(1, MAX_WIDTH / video.videoWidth);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext('2d')!;
    const frames: ExtractedVideo['frames'] = [];
    for (let i = 0; i < count; i++) {
      const time = ((i + 0.5) / count) * duration;
      const seeked = once(video, 'seeked');
      video.currentTime = time;
      await seeked;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      frames.push({ time, dataUrl: canvas.toDataURL('image/jpeg', 0.85) });
    }
    return { duration, width: video.videoWidth, height: video.videoHeight, frames };
  } finally {
    URL.revokeObjectURL(url);
  }
}
