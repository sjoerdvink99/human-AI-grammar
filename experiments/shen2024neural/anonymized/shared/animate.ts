// Process 19 tool steps: r41* keyframes -> [tool translate] -> r42 camera path -> [tool execute] -> r43 frames.
import type { Camera, Keyframe, Scene } from './types';
import { renderScene } from './render';

export const MAX_FRAMES = 240;

/** [tool translate] r41* -> r42: linearly interpolated cameras. */
export function keyframesToPath(keys: Keyframe[], base: Camera): Camera[] {
  if (!keys.length) return [];
  const cam = (k: Keyframe): Camera => ({ ...base, azimuth: k.azimuth, elevation: k.elevation, distance: k.distance });
  if (keys.length === 1) return [cam(keys[0])];
  const path: Camera[] = [];
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i], b = keys[i + 1];
    const n = Math.max(1, Math.round(a.frames));
    for (let s = 0; s < n; s++) {
      const t = s / n;
      path.push({ ...base, azimuth: a.azimuth + (b.azimuth - a.azimuth) * t, elevation: a.elevation + (b.elevation - a.elevation) * t, distance: a.distance + (b.distance - a.distance) * t });
      if (path.length >= MAX_FRAMES) return path;
    }
  }
  path.push(cam(keys[keys.length - 1]));
  return path.slice(0, MAX_FRAMES);
}

/** [tool execute] r1_3 + r42 -> r43: render every camera on the path. */
export function executePath(scene: Scene, path: Camera[]): string[] {
  return path.map((c, i) => renderScene(scene, c, { idPrefix: `a${i}_` }));
}
