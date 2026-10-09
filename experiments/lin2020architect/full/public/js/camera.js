// camera_feed_1: the live camera image (webcam / phone rear camera), or a still photo fallback.
export const cameraFeed = {
  video: document.createElement('video'),
  img: document.createElement('img'),
  mode: 'none', // 'live' | 'photo' | 'none'
  aspect: 4 / 3,
  listeners: new Set(),
};
cameraFeed.video.playsInline = true;
cameraFeed.video.muted = true;
cameraFeed.video.autoplay = true;
cameraFeed.video.className = 'feed';
cameraFeed.img.className = 'feed';

function notify() { cameraFeed.listeners.forEach((fn) => fn(cameraFeed)); }
export function onFeedChange(fn) { cameraFeed.listeners.add(fn); }

export function feedElement() {
  return cameraFeed.mode === 'photo' ? cameraFeed.img : cameraFeed.video;
}

export async function startCamera() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    cameraFeed.video.srcObject = stream;
    await cameraFeed.video.play().catch(() => {});
    await new Promise((r) => (cameraFeed.video.videoWidth ? r() : cameraFeed.video.addEventListener('loadedmetadata', r, { once: true })));
    cameraFeed.aspect = cameraFeed.video.videoWidth / cameraFeed.video.videoHeight;
    cameraFeed.mode = 'live';
  } catch (e) {
    console.warn('camera unavailable', e);
    cameraFeed.mode = 'none';
  }
  notify();
  return cameraFeed.mode;
}

export function usePhoto(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    cameraFeed.img.onload = () => {
      cameraFeed.aspect = cameraFeed.img.naturalWidth / cameraFeed.img.naturalHeight;
      cameraFeed.mode = 'photo';
      notify();
      resolve();
    };
    cameraFeed.img.src = url;
  });
}

/** Capture the current camera frame as a JPEG data URL (input to model_1 / model_2). */
export function captureFrame(maxWidth = 768) {
  const el = feedElement();
  const w = cameraFeed.mode === 'photo' ? el.naturalWidth : el.videoWidth;
  const h = cameraFeed.mode === 'photo' ? el.naturalHeight : el.videoHeight;
  if (cameraFeed.mode === 'none' || !w || !h) return null;
  const scale = Math.min(1, maxWidth / w);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  canvas.getContext('2d').drawImage(el, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.85);
}
