// P19 tools: camera_bookmarks -> camera_path (translate); camera_path -> tour (execute, in viewer.ts).
import * as THREE from 'three';
import type { CameraView, Vec3 } from '../state/types';

export interface CameraPath { positions: Vec3[]; targets: Vec3[]; fovs: number[] }

/** P19 [tool translate]: (camera_bookmarks_1)* -> camera_path_1. Centripetal Catmull-Rom through bookmark positions and targets. */
export function buildCameraPath(bookmarks: CameraView[], samplesPerSegment = 60): CameraPath {
  if (bookmarks.length < 2) throw new Error('a tour needs at least two camera bookmarks');
  const pos = new THREE.CatmullRomCurve3(bookmarks.map((b) => new THREE.Vector3(...b.position)), false, 'centripetal');
  const tgt = new THREE.CatmullRomCurve3(bookmarks.map((b) => new THREE.Vector3(...b.target)), false, 'centripetal');
  const n = samplesPerSegment * (bookmarks.length - 1);
  const positions: Vec3[] = [], targets: Vec3[] = [], fovs: number[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const p = pos.getPoint(t), q = tgt.getPoint(t);
    positions.push([p.x, p.y, p.z]);
    targets.push([q.x, q.y, q.z]);
    const f = t * (bookmarks.length - 1);
    const a = Math.min(bookmarks.length - 2, Math.floor(f));
    fovs.push(THREE.MathUtils.lerp(bookmarks[a].fov, bookmarks[a + 1].fov, f - a));
  }
  return { positions, targets, fovs };
}
