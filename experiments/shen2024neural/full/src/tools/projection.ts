// Projection tool steps (tool translate): strokes between planes (P1), images onto planes (P6, P7, P8),
// and scene geometry into image space (P3–P5, P7).
import * as THREE from 'three';
import type { CameraSnapshot, CanvasPlane, Stroke, Vec2 } from '../types';
import { loadImage } from './svgTools';

export const PX_PER_M = 200;
export const paintSize = (p: CanvasPlane) => {
  const s = Math.min(1, 2048 / Math.max(p.width * PX_PER_M, p.height * PX_PER_M));
  return { w: Math.max(16, Math.round(p.width * PX_PER_M * s)), h: Math.max(16, Math.round(p.height * PX_PER_M * s)) };
};

export function planeMatrix(p: CanvasPlane): THREE.Matrix4 {
  return new THREE.Matrix4().compose(new THREE.Vector3(...p.position), new THREE.Quaternion(...p.quaternion), new THREE.Vector3(1, 1, 1));
}

export function snapshotCamera(cam: THREE.Camera, target?: THREE.Vector3): CameraSnapshot {
  cam.updateMatrixWorld();
  const pc = cam as THREE.PerspectiveCamera;
  const oc = cam as THREE.OrthographicCamera;
  const isOrtho = (cam as any).isOrthographicCamera;
  return {
    type: isOrtho ? 'orthographic' : 'perspective',
    position: cam.position.toArray() as any,
    quaternion: cam.quaternion.toArray() as any,
    fov: isOrtho ? 0 : pc.fov,
    aspect: isOrtho ? (oc.right - oc.left) / (oc.top - oc.bottom) : pc.aspect,
    near: (cam as any).near,
    far: (cam as any).far,
    ortho: isOrtho ? { halfW: (oc.right - oc.left) / 2, halfH: (oc.top - oc.bottom) / 2 } : undefined,
    target: target?.toArray() as any,
  };
}

export function cameraFromSnapshot(s: CameraSnapshot, aspectOverride?: number): THREE.Camera {
  let cam: THREE.Camera;
  if (s.type === 'orthographic' && s.ortho) {
    const { halfW, halfH } = s.ortho;
    cam = new THREE.OrthographicCamera(-halfW, halfW, halfH, -halfH, s.near, s.far);
  } else {
    cam = new THREE.PerspectiveCamera(s.fov, aspectOverride ?? s.aspect, s.near, s.far);
  }
  cam.position.set(...s.position);
  cam.quaternion.set(...s.quaternion);
  cam.updateMatrixWorld(true);
  (cam as any).updateProjectionMatrix();
  return cam;
}

/** Frontal orthographic camera that frames a canvas exactly (used for canvas_render). */
export function frontalSnapshot(p: CanvasPlane): CameraSnapshot {
  const m = planeMatrix(p);
  const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(new THREE.Quaternion(...p.quaternion));
  const pos = new THREE.Vector3(...p.position).addScaledVector(normal, 5);
  void m;
  return {
    type: 'orthographic',
    position: pos.toArray() as any,
    quaternion: p.quaternion,
    fov: 0,
    aspect: p.width / p.height,
    near: 0.01,
    far: 100,
    ortho: { halfW: p.width / 2, halfH: p.height / 2 },
  };
}

/** Project canvas-local stroke points into the pixel space of an image rendered by `cam` (w×h). */
export function strokesToImage(p: CanvasPlane, strokes: Stroke[], cam: THREE.Camera, w: number, h: number): Vec2[][] {
  const m = planeMatrix(p);
  const v = new THREE.Vector3();
  return strokes.map((s) =>
    s.points.map(([x, y]) => {
      v.set(x, y, 0).applyMatrix4(m).project(cam);
      return [((v.x + 1) / 2) * w, ((1 - v.y) / 2) * h] as Vec2;
    }),
  );
}

export function pathData(polys: Vec2[][]): string {
  return polys
    .filter((p) => p.length)
    .map((p) => 'M' + p.map(([x, y]) => `${x.toFixed(0)} ${y.toFixed(0)}`).join(' L'))
    .join('\n');
}

/**
 * P1 tool translate: re-project strokes from their canvas onto a target plane along rays from the camera,
 * so they look the same from the current viewpoint.
 */
export function projectStrokes(strokes: Stroke[], src: CanvasPlane, dst: CanvasPlane, cam: THREE.Camera): Stroke[] {
  const ms = planeMatrix(src);
  const md = planeMatrix(dst);
  const mdInv = md.clone().invert();
  const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(new THREE.Quaternion(...dst.quaternion));
  const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, new THREE.Vector3(...dst.position));
  const camPos = new THREE.Vector3().setFromMatrixPosition(cam.matrixWorld);
  const camDir = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
  const isOrtho = (cam as any).isOrthographicCamera;
  const out: Stroke[] = [];
  for (const s of strokes) {
    const pts: Vec2[] = [];
    let ratio = 0;
    let n = 0;
    for (const [x, y] of s.points) {
      const w = new THREE.Vector3(x, y, 0).applyMatrix4(ms);
      const ray = isOrtho
        ? new THREE.Ray(w.clone().addScaledVector(camDir, -1000), camDir)
        : new THREE.Ray(camPos, w.clone().sub(camPos).normalize());
      const hit = ray.intersectPlane(plane, new THREE.Vector3());
      if (!hit) continue;
      if (!isOrtho) {
        ratio += hit.distanceTo(camPos) / Math.max(1e-6, w.distanceTo(camPos));
        n++;
      }
      const l = hit.applyMatrix4(mdInv);
      pts.push([l.x, l.y]);
    }
    if (pts.length >= 2) out.push({ ...s, points: pts, width: s.width * (n ? ratio / n : 1) });
  }
  return out;
}

/**
 * P6/P7/P8 tool translate: project an image (as if seen through `cam`, filling its frame) onto a canvas plane.
 * Each texel of the plane's paint layer is mapped through the camera's view-projection — an exact projective
 * warp of the image onto the plane — and alpha-composited over the existing paint.
 */
export async function projectImageOntoCanvas(
  plane: CanvasPlane,
  image: HTMLCanvasElement,
  cam: THREE.Camera,
  clip?: (u: number, v: number) => boolean, // optional pixel mask in image space
): Promise<string> {
  const { w, h } = paintSize(plane);
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d')!;
  if (plane.paint) ctx.drawImage(await loadImage(plane.paint), 0, 0, w, h);
  const dst = ctx.getImageData(0, 0, w, h);
  const iw = image.width;
  const ih = image.height;
  const src = image.getContext('2d')!.getImageData(0, 0, iw, ih).data;
  cam.updateMatrixWorld();
  const M = new THREE.Matrix4().multiplyMatrices((cam as any).projectionMatrix, cam.matrixWorldInverse).multiply(planeMatrix(plane));
  const e = M.elements;
  for (let ty = 0; ty < h; ty++) {
    const ly = (0.5 - (ty + 0.5) / h) * plane.height;
    for (let tx = 0; tx < w; tx++) {
      const lx = ((tx + 0.5) / w - 0.5) * plane.width;
      const cw = e[3] * lx + e[7] * ly + e[15];
      if (cw <= 1e-6) continue; // behind the camera
      const nx = (e[0] * lx + e[4] * ly + e[12]) / cw;
      const ny = (e[1] * lx + e[5] * ly + e[13]) / cw;
      if (nx < -1 || nx > 1 || ny < -1 || ny > 1) continue;
      const u = Math.min(iw - 1, Math.floor(((nx + 1) / 2) * iw));
      const v = Math.min(ih - 1, Math.floor(((1 - ny) / 2) * ih));
      if (clip && !clip(u, v)) continue;
      const si = (v * iw + u) * 4;
      const a = src[si + 3] / 255;
      if (a <= 0) continue;
      const di = (ty * w + tx) * 4;
      const da = dst.data[di + 3] / 255;
      const oa = a + da * (1 - a);
      for (let c = 0; c < 3; c++) dst.data[di + c] = (src[si + c] * a + dst.data[di + c] * da * (1 - a)) / oa;
      dst.data[di + 3] = oa * 255;
    }
  }
  ctx.putImageData(dst, 0, 0);
  return out.toDataURL('image/png');
}
