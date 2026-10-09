import type { Box, Frame } from '../types';

export const frameKey = (t: number) => t.toFixed(1);

/** Deterministic frame decoder working on a private hidden <video> element. */
export class FrameGrabber {
  private video: HTMLVideoElement;
  private ready: Promise<void>;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(url: string) {
    this.video = document.createElement('video');
    this.video.muted = true;
    this.video.preload = 'auto';
    this.video.crossOrigin = 'anonymous';
    this.video.src = url;
    this.ready = new Promise((res, rej) => {
      this.video.addEventListener('loadeddata', () => res(), { once: true });
      this.video.addEventListener('error', () => rej(new Error('cannot decode video')), { once: true });
    });
  }

  get duration() { return this.video.duration; }

  private async seek(t: number) {
    await this.ready;
    const v = this.video;
    const target = Math.min(Math.max(0, t), Math.max(0, v.duration - 0.05));
    if (Math.abs(v.currentTime - target) < 0.001 && v.readyState >= 2) return;
    await new Promise<void>((res) => {
      const done = () => { v.removeEventListener('seeked', done); res(); };
      v.addEventListener('seeked', done);
      v.currentTime = target;
    });
  }

  /** Serialise access to the element. */
  private run<T>(fn: () => Promise<T>): Promise<T> {
    const p = this.queue.then(fn, fn);
    this.queue = p.catch(() => undefined);
    return p;
  }

  grab(t: number, maxWidth = 640): Promise<Frame> {
    return this.run(async () => {
      await this.seek(t);
      const v = this.video;
      const scale = Math.min(1, maxWidth / v.videoWidth);
      const c = document.createElement('canvas');
      c.width = Math.round(v.videoWidth * scale);
      c.height = Math.round(v.videoHeight * scale);
      c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height);
      return { key: frameKey(t), time: Number(t.toFixed(1)), dataUrl: c.toDataURL('image/jpeg', 0.85) };
    });
  }

  /** Small RGB pixel buffer for analysis. */
  pixels(t: number, w = 64, h = 36): Promise<Uint8ClampedArray> {
    return this.run(async () => {
      await this.seek(t);
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const ctx = c.getContext('2d', { willReadFrequently: true })!;
      ctx.drawImage(this.video, 0, 0, w, h);
      return ctx.getImageData(0, 0, w, h).data;
    });
  }
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = rej;
    img.src = src;
  });
}

/** Crop a normalised box out of a frame image. */
export async function cropFrame(dataUrl: string, box: Box | null | undefined): Promise<string> {
  const img = await loadImage(dataUrl);
  const b = box ?? { x: 0, y: 0, w: 1, h: 1 };
  const sx = b.x * img.width, sy = b.y * img.height;
  const sw = Math.max(1, b.w * img.width), sh = Math.max(1, b.h * img.height);
  const c = document.createElement('canvas');
  c.width = Math.round(sw); c.height = Math.round(sh);
  c.getContext('2d')!.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.9);
}

export const DEFAULT_BOX: Box = { x: 0.25, y: 0.25, w: 0.5, h: 0.5, score: null };
