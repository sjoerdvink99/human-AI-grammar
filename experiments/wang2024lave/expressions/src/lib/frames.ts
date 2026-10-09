// Process 1, tool_1 extract: sample frames from a footage file in the browser (no ffmpeg needed).
export const MAX_FRAMES = 12;
export const MIN_INTERVAL = 2; // seconds

export function frameTimes(duration: number): number[] {
  const n = Math.max(1, Math.min(MAX_FRAMES, Math.round(duration / MIN_INTERVAL)));
  return Array.from({ length: n }, (_, i) => +(((i + 0.5) * duration) / n).toFixed(2));
}

function once(el: HTMLElement, ev: string): Promise<void> {
  return new Promise((res, rej) => {
    el.addEventListener(ev, () => res(), { once: true });
    el.addEventListener("error", () => rej(new Error("Cannot decode this video in the browser")), { once: true });
  });
}

export async function sampleFrames(file: File): Promise<{ duration: number; frames: { time: number; blob: Blob }[] }> {
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.preload = "auto";
  video.src = url;
  try {
    await once(video, "loadeddata");
    let duration = video.duration;
    if (duration === Infinity) {
      // Recorded WebM files often lack a duration header: seeking far forward makes the browser compute it.
      video.currentTime = 1e101;
      await once(video, "seeked");
      duration = video.duration;
    }
    if (!Number.isFinite(duration) || duration <= 0) throw new Error("Video has no duration");
    const w = 480;
    const h = Math.round((w * video.videoHeight) / video.videoWidth) || 270;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d")!;
    const frames: { time: number; blob: Blob }[] = [];
    for (const t of frameTimes(duration)) {
      video.currentTime = t;
      await once(video, "seeked");
      ctx.drawImage(video, 0, 0, w, h);
      const blob = await new Promise<Blob>((res) => canvas.toBlob((b) => res(b!), "image/jpeg", 0.8));
      frames.push({ time: t, blob });
    }
    return { duration, frames };
  } finally {
    URL.revokeObjectURL(url);
  }
}
