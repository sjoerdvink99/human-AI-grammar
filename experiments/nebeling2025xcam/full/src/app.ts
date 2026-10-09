import type * as THREE from 'three';
import type { World } from './scene/world';
import type { CameraSet } from './camera/cameras';
import type { Views } from './render/views';

export type InteractionMode = 'navigate' | 'move-camera' | 'viewfinder' | 'track' | 'calibrate';

/** Shared context handed to every process module. */
export interface App {
  world: World;
  cameras: CameraSet;
  views: Views;
  /** the operator's own eye (desktop orbit camera, replaced by the headset in VR) */
  operator: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  viewport: HTMLElement;
  mode: InteractionMode;
  setMode(m: InteractionMode): void;
  /** normalized pointer position in the operator view, or null when outside */
  pointer: THREE.Vector2 | null;
  log(process: number, step: string, detail?: string): void;
}

export interface LogEntry {
  t: number;
  process: number;
  step: string;
  detail: string;
}

export const PROCESS_NAMES: Record<number, string> = {
  1: 'Manual camera control',
  2: 'Gaze-based autofocus',
  3: 'Gesture-based viewfinding',
  4: 'Voice-directed object targeting',
  5: 'Camera motion along a virtual track',
  6: 'Automatic active-speaker tracking',
  7: 'Activity-based camera targeting',
  8: 'Manual multicamera switching',
  9: 'Automatic multicamera switching',
  10: 'Video capture and playback',
  11: '3D scene capture and replay',
  12: 'Mixed reality camera alignment',
};
