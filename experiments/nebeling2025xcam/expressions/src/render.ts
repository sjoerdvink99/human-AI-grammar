// tool_1 translate: render scene + camera record into visual artifacts (view, producer_view, …).
import * as THREE from 'three';

const MAX_W = 1920;
const MAX_H = 1200;

/** One offscreen WebGL renderer shared by every view; each view is a 2D canvas we copy into. */
export class SharedRenderer {
  gl: THREE.WebGLRenderer;
  constructor() {
    this.gl = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.gl.setPixelRatio(1);
    this.gl.setSize(MAX_W, MAX_H, false);
    this.gl.shadowMap.enabled = true;
    this.gl.shadowMap.type = THREE.PCFSoftShadowMap;
  }

  /** Resize a target canvas to its CSS size (capped) and return its pixel size. */
  static fit(canvas: HTMLCanvasElement, maxDpr = 1.5) {
    const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    const w = Math.max(2, Math.min(MAX_W, Math.round(canvas.clientWidth * dpr)));
    const h = Math.max(2, Math.min(MAX_H, Math.round(canvas.clientHeight * dpr)));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    return { w, h };
  }

  /** Render `scene` with `camera` into a 2D canvas. Set `clear` false to composite over existing pixels. */
  render(scene: THREE.Scene, camera: THREE.Camera, target: HTMLCanvasElement, opts: { clear?: boolean; alpha?: number; size?: { w: number; h: number } } = {}) {
    if (!opts.size && (!target.isConnected || target.clientWidth === 0)) return;
    const { w, h } = opts.size ?? SharedRenderer.fit(target);
    if (opts.size) {
      target.width = w;
      target.height = h;
    }
    if (camera instanceof THREE.PerspectiveCamera) {
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
    this.gl.setViewport(0, 0, w, h);
    this.gl.setScissor(0, 0, w, h);
    this.gl.setScissorTest(true);
    this.gl.setClearColor(0x000000, 0);
    this.gl.clear();
    this.gl.render(scene, camera);
    const ctx = target.getContext('2d')!;
    if (opts.clear !== false) ctx.clearRect(0, 0, w, h);
    ctx.globalAlpha = opts.alpha ?? 1;
    ctx.drawImage(this.gl.domElement, 0, MAX_H - h, w, h, 0, 0, w, h);
    ctx.globalAlpha = 1;
  }
}

/** Little camera body used to show virtual cameras in the director's scene view. */
export function makeCameraModel(color: number, label?: string) {
  const g = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({ color });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.25, 0.45), mat);
  const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.13, 0.22, 16), mat);
  lens.rotation.x = Math.PI / 2;
  lens.position.z = -0.32;
  g.add(body, lens);
  if (label) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 64;
    const x = c.getContext('2d')!;
    x.fillStyle = 'rgba(0,0,0,0.6)';
    x.fillRect(0, 0, 256, 64);
    x.fillStyle = '#fff';
    x.font = 'bold 36px system-ui';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillText(label, 128, 32);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false }));
    sp.scale.set(1.2, 0.3, 1);
    sp.position.y = 0.45;
    g.add(sp);
  }
  return g;
}
