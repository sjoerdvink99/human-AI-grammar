// Samples evenly spaced JPEG frames from a local video file in the browser.
// These frames are what the vision models (model_1 … model_5) see.

export async function sampleFrames(file, { count = 8, maxWidth = 480 } = {}) {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = url;
  await new Promise((resolve, reject) => {
    video.onloadedmetadata = resolve;
    video.onerror = () => reject(new Error('This browser cannot decode the video. Try MP4 (H.264) or WebM.'));
  });
  if (!Number.isFinite(video.duration)) {
    // some WebM files report Infinity until fully scanned
    video.currentTime = 1e9;
    await new Promise((r) => { video.onseeked = r; });
  }
  const duration = video.duration || 1;
  const width = video.videoWidth;
  const height = video.videoHeight;
  const scale = Math.min(1, maxWidth / width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext('2d');
  const frames = [];
  for (let i = 0; i < count; i++) {
    const t = Math.min(duration - 0.01, ((i + 0.5) / count) * duration);
    video.currentTime = t;
    await new Promise((r) => { video.onseeked = r; });
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    frames.push({ t: +t.toFixed(3), data: canvas.toDataURL('image/jpeg', 0.82) });
  }
  URL.revokeObjectURL(url);
  return { duration, width, height, frames };
}
