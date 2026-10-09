// Simulated AR device sensors: camera (RGB, under-exposed + noisy), LiDAR-like depth
// (limited range, dropouts, noise) and tracked camera pose. Produces the inputs of process 1
// (rgb_frames_1, depth_maps_1, camera_poses_1) and the live camera_frames_1 of process 2.
import * as THREE from "three";
import type { CameraPose, CaptureFrame } from "../../shared/types";
import { EYE_HEIGHT } from "./world";

export const CAP_W = 320;
export const CAP_H = 240;
export const VFOV = 60;
const DEPTH_RANGE = 5.0;

const depthMaterial = new THREE.ShaderMaterial({
  vertexShader: `varying float vz; void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vz = -mv.z; gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `varying float vz; void main(){ gl_FragColor = vec4(vz, 0.0, 0.0, 1.0); }`,
});

let renderer: THREE.WebGLRenderer | null = null;
function getRenderer() {
  if (!renderer) {
    renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
    renderer.setSize(CAP_W, CAP_H);
    renderer.shadowMap.enabled = true;
  }
  return renderer;
}

// deterministic noise
let seed = 1234;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const gauss = () => Math.sqrt(-2 * Math.log(rand() + 1e-9)) * Math.cos(2 * Math.PI * rand());

export function makeCamera(w = CAP_W, h = CAP_H) {
  const cam = new THREE.PerspectiveCamera(VFOV, w / h, 0.05, 200);
  return cam;
}

export function poseOf(cam: THREE.PerspectiveCamera, w = CAP_W, h = CAP_H): CameraPose {
  const fy = h / 2 / Math.tan((cam.fov * Math.PI) / 360);
  return {
    position: cam.position.toArray() as [number, number, number],
    quaternion: cam.quaternion.toArray() as [number, number, number, number],
    fx: fy, fy, cx: w / 2, cy: h / 2, width: w, height: h,
  };
}

/** Render RGB into an RGBA byte array (top row first). */
export function renderRgb(scene: THREE.Scene, cam: THREE.PerspectiveCamera, w = CAP_W, h = CAP_H, srgb = true): Uint8ClampedArray {
  const r = getRenderer();
  const rt = new THREE.WebGLRenderTarget(w, h, { colorSpace: srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace });
  r.setRenderTarget(rt);
  r.setClearColor(0x000000, 0);
  r.clear();
  r.render(scene, cam);
  const buf = new Uint8Array(w * h * 4);
  r.readRenderTargetPixels(rt, 0, 0, w, h, buf);
  r.setRenderTarget(null);
  rt.dispose();
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) out.set(buf.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
  return out;
}

function renderDepth(scene: THREE.Scene, cam: THREE.PerspectiveCamera): Float32Array {
  const r = getRenderer();
  const rt = new THREE.WebGLRenderTarget(CAP_W, CAP_H, { type: THREE.FloatType });
  const bg = scene.background;
  scene.background = null;
  scene.overrideMaterial = depthMaterial;
  r.setRenderTarget(rt);
  r.setClearColor(0x000000, 0);
  r.clear();
  r.render(scene, cam);
  const buf = new Float32Array(CAP_W * CAP_H * 4);
  r.readRenderTargetPixels(rt, 0, 0, CAP_W, CAP_H, buf);
  r.setRenderTarget(null);
  scene.overrideMaterial = null;
  scene.background = bg;
  rt.dispose();
  const out = new Float32Array(CAP_W * CAP_H);
  for (let y = 0; y < CAP_H; y++) for (let x = 0; x < CAP_W; x++) out[y * CAP_W + x] = buf[((CAP_H - 1 - y) * CAP_W + x) * 4];
  return out;
}

function toPngBase64(rgba: Uint8ClampedArray, w: number, h: number): string {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  c.getContext("2d")!.putImageData(new ImageData(rgba as unknown as Uint8ClampedArray<ArrayBuffer>, w, h), 0, 0);
  return c.toDataURL("image/png").split(",")[1];
}
function f32ToBase64(a: Float32Array): string {
  const bytes = new Uint8Array(a.buffer);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export function base64ToF32(b64: string): Float32Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Float32Array(bytes.buffer);
}

/** One sensor frame from the simulated device. */
export function captureFrame(scene: THREE.Scene, cam: THREE.PerspectiveCamera, index: number): CaptureFrame {
  cam.updateMatrixWorld();
  const rgb = renderRgb(scene, cam);
  // camera degradation: under-exposure + sensor noise
  for (let i = 0; i < rgb.length; i += 4) for (let c = 0; c < 3; c++) rgb[i + c] = rgb[i + c] * 0.5 + gauss() * 7;
  const depth = renderDepth(scene, cam);
  // depth sensor: limited range, noise, dropout blobs
  for (let i = 0; i < depth.length; i++) {
    const z = depth[i];
    depth[i] = z > 0 && z <= DEPTH_RANGE ? z * (1 + gauss() * 0.01) : 0;
  }
  for (let k = 0; k < 6; k++) {
    const cx = rand() * CAP_W, cy = rand() * CAP_H, r = 6 + rand() * 14;
    for (let y = Math.max(0, cy - r) | 0; y < Math.min(CAP_H, cy + r); y++)
      for (let x = Math.max(0, cx - r) | 0; x < Math.min(CAP_W, cx + r); x++) if ((x - cx) ** 2 + (y - cy) ** 2 < r * r) depth[y * CAP_W + x] = 0;
  }
  return { index, rgbPng: toPngBase64(rgb, CAP_W, CAP_H), depth: f32ToBase64(depth), pose: poseOf(cam) };
}

/** The scan path: N views on a circle around the plaza, looking at its centre. */
export function scanPath(n = 8, radius = 6.5): THREE.PerspectiveCamera[] {
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    const cam = makeCamera();
    cam.position.set(Math.sin(a) * radius, EYE_HEIGHT, Math.cos(a) * radius);
    cam.lookAt(0, 0.6, 0);
    cam.updateMatrixWorld();
    return cam;
  });
}
