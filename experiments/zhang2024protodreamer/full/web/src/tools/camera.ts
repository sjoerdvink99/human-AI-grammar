// tool_1 translate: physical_model -> captured_image, via the device camera (getUserMedia).
import { toPhoto, type Photo } from './image';

export async function openCamera(video: HTMLVideoElement): Promise<MediaStream> {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 960 } },
    audio: false,
  });
  video.srcObject = stream;
  await video.play();
  return stream;
}

export function closeCamera(stream: MediaStream | null) {
  stream?.getTracks().forEach((t) => t.stop());
}

export function capture(video: HTMLVideoElement): Promise<Photo> {
  return toPhoto(video as any);
}

export function readFile(file: File): Promise<Photo> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => toPhoto(r.result as string).then(resolve, reject);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}
