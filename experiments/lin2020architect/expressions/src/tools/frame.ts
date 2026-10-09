// Frame utilities: webcam capture, file upload, and the outlined frame sent to model_1.
import type { Plane } from '../../shared/types.ts';
import { loadImage } from './planes.ts';

export function captureVideoFrame(video: HTMLVideoElement, maxW = 640): string {
  const scale = Math.min(1, maxW / video.videoWidth);
  const c = document.createElement('canvas');
  c.width = Math.round(video.videoWidth * scale);
  c.height = Math.round(video.videoHeight * scale);
  c.getContext('2d')!.drawImage(video, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.85);
}

export async function fileToFrame(file: File, maxW = 640): Promise<{ dataUrl: string; width: number; height: number }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const scale = Math.min(1, maxW / img.naturalWidth);
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * scale);
    c.height = Math.round(img.naturalHeight * scale);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return { dataUrl: c.toDataURL('image/jpeg', 0.85), width: c.width, height: c.height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Draw a magenta rectangle around the plane on a copy of the frame (input to model_1 assign). */
export async function outlinePlane(frame: string, plane: Plane): Promise<string> {
  const img = await loadImage(frame);
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const g = c.getContext('2d')!;
  g.drawImage(img, 0, 0);
  g.strokeStyle = '#ff00ff';
  g.lineWidth = Math.max(3, c.width / 150);
  const { x, y, w, h } = plane.bbox;
  g.strokeRect(x * c.width, y * c.height, w * c.width, h * c.height);
  return c.toDataURL('image/jpeg', 0.9);
}
