// tool_1: the gaze tracker. Produces a stream of eye feature vectors from the webcam
// (MediaPipe Face Landmarker) or, as a fallback for machines without a camera, from the mouse.
// With a trained gaze_mapping it turns features into gaze estimates.

import type { GazeMapping, GazeSource, Point } from '../types';
import { extractEyeFeatures } from './features';
import { predictGaze } from './ridge';

const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

type Listener = (features: number[], t: number) => void;

export class GazeTracker {
  source: GazeSource = 'mouse';
  video: HTMLVideoElement | null = null;
  private listeners = new Set<Listener>();
  private raf = 0;
  private stopMouse: (() => void) | null = null;
  private lastFeatures: number[] | null = null;
  faceVisible = false;

  async start(source: GazeSource): Promise<void> {
    this.stop();
    this.source = source;
    if (source === 'mouse') {
      const onMove = (e: MouseEvent) => this.emit([e.clientX / window.innerWidth, e.clientY / window.innerHeight]);
      window.addEventListener('mousemove', onMove);
      this.stopMouse = () => window.removeEventListener('mousemove', onMove);
      return;
    }
    const { FaceLandmarker, FilesetResolver } = await import('@mediapipe/tasks-vision');
    const fileset = await FilesetResolver.forVisionTasks('/mediapipe/wasm');
    const landmarker = await FaceLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: MODEL_URL, delegate: 'GPU' },
      runningMode: 'VIDEO',
      numFaces: 1,
    });
    const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: 'user' } });
    const video = document.createElement('video');
    video.srcObject = stream;
    video.muted = true;
    video.playsInline = true;
    await video.play();
    this.video = video;
    let lastTime = -1;
    const loop = () => {
      if (video.currentTime !== lastTime && video.readyState >= 2) {
        lastTime = video.currentTime;
        const res = landmarker.detectForVideo(video, performance.now());
        const lm = res.faceLandmarks?.[0];
        const f = lm ? extractEyeFeatures(lm) : null;
        this.faceVisible = !!f;
        if (f) this.emit(f);
      }
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
    this.stopVideo = () => {
      landmarker.close();
      stream.getTracks().forEach((t) => t.stop());
    };
  }

  private stopVideo: (() => void) | null = null;

  stop() {
    cancelAnimationFrame(this.raf);
    this.stopMouse?.();
    this.stopMouse = null;
    this.stopVideo?.();
    this.stopVideo = null;
    this.video = null;
  }

  private emit(f: number[]) {
    this.lastFeatures = f;
    const t = performance.now();
    for (const l of this.listeners) l(f, t);
  }

  subscribe(l: Listener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  latest(): number[] | null {
    return this.lastFeatures;
  }
}

/** Exponential smoothing of gaze points to reduce webcam jitter. */
export function makeSmoother(alpha = 0.35) {
  let prev: Point | null = null;
  return (p: Point): Point => {
    prev = prev ? { x: prev.x + alpha * (p.x - prev.x), y: prev.y + alpha * (p.y - prev.y) } : p;
    return prev;
  };
}

export function toGaze(mapping: GazeMapping, features: number[]): Point {
  return predictGaze(mapping, features);
}

export const tracker = new GazeTracker();
