// Process 4, tool_1 translate: force_2 + force_deviation_1 + visual_anchor_1 → bar_1
// A 2D bar whose height is the applied force; blue = below, green = near, red = above the target.
import * as THREE from 'three';
import { forceBand } from '../shared/vibration';
import type { VisualAnchor } from '../shared/types';

export const BAND_COLORS = { below: 0x3b82f6, near: 0x22c55e, above: 0xef4444 } as const;

const W = 0.045, H = 0.2;

function textSprite() {
  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = 96;
  const tex = new THREE.CanvasTexture(canvas);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.09, 0.034), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false }));
  return {
    mesh,
    set(text: string, sub: string) {
      const ctx = canvas.getContext('2d')!;
      ctx.clearRect(0, 0, 256, 96);
      ctx.fillStyle = 'rgba(10,12,14,0.75)';
      ctx.fillRect(0, 0, 256, 96);
      ctx.fillStyle = '#fff'; ctx.font = 'bold 44px system-ui'; ctx.textAlign = 'center';
      ctx.fillText(text, 128, 46);
      ctx.fillStyle = '#bbb'; ctx.font = '26px system-ui';
      ctx.fillText(sub, 128, 82);
      tex.needsUpdate = true;
    },
  };
}

export class BarFeedback {
  readonly group = new THREE.Group();
  private fill: THREE.Mesh;
  private fillMat = new THREE.MeshBasicMaterial({ color: BAND_COLORS.near, depthTest: false, transparent: true, opacity: 0.95 });
  private targetLine: THREE.Mesh;
  private label = textSprite();
  private lastText = '';

  constructor(scene: THREE.Scene) {
    const bg = new THREE.Mesh(new THREE.PlaneGeometry(W + 0.01, H + 0.01), new THREE.MeshBasicMaterial({ color: 0x0c0e10, transparent: true, opacity: 0.6, depthTest: false }));
    bg.position.y = H / 2;
    const frame = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.PlaneGeometry(W + 0.01, H + 0.01)),
      new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, depthTest: false }),
    );
    frame.position.y = H / 2;
    const fillGeo = new THREE.PlaneGeometry(W, 1);
    fillGeo.translate(0, 0.5, 0);
    this.fill = new THREE.Mesh(fillGeo, this.fillMat);
    this.targetLine = new THREE.Mesh(new THREE.PlaneGeometry(W + 0.022, 0.004), new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false }));
    this.label.mesh.position.y = H + 0.03;
    this.group.add(bg, frame, this.fill, this.targetLine, this.label.mesh);
    this.group.children.forEach((c) => (c.renderOrder = 10));
    this.fill.renderOrder = 11; this.targetLine.renderOrder = 12; this.label.mesh.renderOrder = 12;
    this.group.visible = false;
    scene.add(this.group);
  }

  /** bar_1 — rendered at visual_anchor_1; scale runs from 0 to max_force. */
  update(force: number, deviation: number, target: number, maxForce: number, anchor: VisualAnchor) {
    const scaleMax = Math.max(maxForce, 1);
    const h = Math.max(0.0005, Math.min(force / scaleMax, 1) * H);
    this.fill.scale.y = h;
    this.targetLine.position.y = Math.min(target / scaleMax, 1) * H;
    this.fillMat.color.setHex(BAND_COLORS[forceBand(deviation)]);
    const text = `${Math.max(force, 0).toFixed(1)} N`;
    const sub = `target ${target.toFixed(1)} N`;
    if (text + sub !== this.lastText) { this.label.set(text, sub); this.lastText = text + sub; }
    this.group.position.set(anchor.position.x, anchor.position.y - H / 2, anchor.position.z);
    this.group.quaternion.set(anchor.orientation.x, anchor.orientation.y, anchor.orientation.z, anchor.orientation.w);
  }
}
