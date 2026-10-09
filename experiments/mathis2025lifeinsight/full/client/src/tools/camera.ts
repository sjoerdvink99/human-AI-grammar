// Wearable camera stand-in: the device camera (rear-facing when available).

export async function startCamera(video: HTMLVideoElement): Promise<MediaStream> {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 960 } },
    audio: false,
  });
  video.srcObject = stream;
  await video.play();
  return stream;
}

/** Captures snapshot_1: one frame from the camera, as a JPEG data URL (long side ≤ 1280 px). */
export function captureSnapshot(video: HTMLVideoElement, maxSide = 1280): string {
  const w = video.videoWidth, h = video.videoHeight;
  if (!w || !h) throw new Error("Camera is not ready");
  const scale = Math.min(1, maxSide / Math.max(w, h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  canvas.getContext("2d")!.drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.85);
}
