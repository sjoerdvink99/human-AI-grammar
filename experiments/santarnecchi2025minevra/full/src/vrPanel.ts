// In-VR floating panel: the same controls as the desktop panel, drawn to a canvas texture,
// with a virtual keyboard (typed prompt_1) and a microphone button (process 1).
import * as THREE from 'three';
import { ENVIRONMENTS, type EnvironmentId } from '../shared/types.ts';
import { isBusy, type AppState } from './state.ts';
import { phaseLabel, svgDataUrl } from './ui.ts';
import type { Engine } from './scene.ts';
import type { Processes } from './processes.ts';
import type { VRSurface } from './manipulation.ts';

const W = 1024, H = 1152;
interface Region { x: number; y: number; w: number; h: number; key: string; act: () => void; enabled: boolean }

export class VRPanel implements VRSurface {
  readonly mesh: THREE.Mesh;
  private canvas = document.createElement('canvas');
  private ctx: CanvasRenderingContext2D;
  private texture: THREE.CanvasTexture;
  private regions: Region[] = [];
  private hoverKey: string | null = null;
  private images = new Map<string, HTMLImageElement>();
  private state: AppState | null = null;

  constructor(private engine: Engine, private proc: Processes) {
    this.canvas.width = W; this.canvas.height = H;
    this.ctx = this.canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1.0, 1.0 * (H / W)),
      new THREE.MeshBasicMaterial({ map: this.texture, transparent: true }),
    );
    this.mesh.position.set(-0.85, 1.35, -0.9);
    this.mesh.rotation.y = 0.6;
    this.mesh.visible = false;
    engine.rig.add(this.mesh);
    engine.renderer.xr.addEventListener('sessionstart', () => { this.mesh.visible = true; this.draw(); });
    engine.renderer.xr.addEventListener('sessionend', () => { this.mesh.visible = false; });
    engine.onChange(() => this.draw());
  }

  update(state: AppState) { this.state = state; this.draw(); }

  click(uv: THREE.Vector2) {
    const r = this.regionAt(uv);
    if (r?.enabled) r.act();
  }

  hover(uv: THREE.Vector2 | null) {
    const key = uv ? this.regionAt(uv)?.key ?? null : null;
    if (key !== this.hoverKey) { this.hoverKey = key; this.draw(); }
  }

  private regionAt(uv: THREE.Vector2) {
    const x = uv.x * W, y = (1 - uv.y) * H;
    return this.regions.find((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);
  }

  private image(key: string, src: string): HTMLImageElement | null {
    let img = this.images.get(key);
    if (!img) {
      img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => this.draw();
      img.src = src;
      this.images.set(key, img);
      if (this.images.size > 64) this.images.delete(this.images.keys().next().value!);
    }
    return img.complete && img.naturalWidth ? img : null;
  }

  private button(x: number, y: number, w: number, h: number, label: string, key: string, act: () => void, opts: { on?: boolean; enabled?: boolean; color?: string } = {}) {
    const enabled = opts.enabled ?? true;
    const c = this.ctx;
    c.fillStyle = !enabled ? '#2a2f3a' : opts.on ? '#3b82f6' : this.hoverKey === key ? '#4b5568' : opts.color ?? '#343b4a';
    c.beginPath(); c.roundRect(x, y, w, h, 12); c.fill();
    c.fillStyle = enabled ? '#fff' : '#777';
    c.font = `${Math.min(30, h * 0.5)}px system-ui, sans-serif`;
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(label, x + w / 2, y + h / 2 + 1);
    this.regions.push({ x, y, w, h, key, act, enabled });
  }

  private draw() {
    if (!this.mesh.visible || !this.state) return;
    const s = this.state, c = this.ctx;
    this.regions = [];
    c.clearRect(0, 0, W, H);
    c.fillStyle = 'rgba(18,22,30,0.92)'; c.beginPath(); c.roundRect(0, 0, W, H, 28); c.fill();
    c.fillStyle = '#fff'; c.textAlign = 'left'; c.textBaseline = 'alphabetic';
    c.font = 'bold 40px system-ui, sans-serif'; c.fillText('System X', 32, 62);

    // Environment
    const envs = Object.entries(ENVIRONMENTS) as [EnvironmentId, (typeof ENVIRONMENTS)[EnvironmentId]][];
    envs.forEach(([id, e], i) => this.button(32 + (i % 3) * 322, 86 + Math.floor(i / 3) * 62, 310, 52, e.label, `env:${id}`, () => this.engine.setEnvironment(id), { on: this.engine.environment === id }));

    // Prompt display
    const text = s.voice.listening ? s.voice.interim || 'Listening…' : s.prompt || 'Type or dictate a request';
    c.fillStyle = '#0c0f15'; c.beginPath(); c.roundRect(32, 220, W - 64, 70, 12); c.fill();
    c.fillStyle = s.prompt || s.voice.listening ? '#fff' : '#777'; c.font = '30px system-ui, sans-serif';
    c.textAlign = 'left'; c.textBaseline = 'middle';
    c.fillText(text.length > 56 ? '…' + text.slice(-55) : text, 48, 256);

    // Virtual keyboard
    const rows = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
    const kw = 88, kh = 60;
    rows.forEach((row, r) => [...row].forEach((ch, i) => {
      const x = 32 + r * 44 + i * (kw + 8);
      this.button(x, 306 + r * 68, kw, kh, ch, `k:${ch}`, () => this.proc.setPrompt(s.prompt + ch));
    }));
    this.button(32 + 2 * 44 + 7 * 96, 306 + 136, 2 * kw + 8, kh, '⌫', 'k:bs', () => this.proc.setPrompt(s.prompt.slice(0, -1)));
    this.button(32, 510, 150, kh, s.voice.listening ? '■ stop' : '🎤 talk', 'mic', () => this.proc.toggleVoice(), { on: s.voice.listening });
    this.button(190, 510, 560, kh, 'space', 'k:sp', () => this.proc.setPrompt(s.prompt + ' '));
    this.button(758, 510, 234, kh, 'clear', 'k:clr', () => this.proc.setPrompt(''));

    // Mode choice
    const busy = isBusy(s.run), canGo = !busy && !!s.prompt.trim();
    this.button(32, 590, 470, 70, '✨ Generate (GenAI)', 'go:genai', () => this.proc.runGenAI(), { enabled: canGo, color: '#6d28d9' });
    this.button(522, 590, 470, 70, '📚 Find in library', 'go:lib', () => this.proc.runLibrary(), { enabled: canGo, color: '#0f766e' });

    // Run status + candidates
    c.textAlign = 'left'; c.textBaseline = 'middle'; c.font = '28px system-ui, sans-serif';
    c.fillStyle = s.run?.phase === 'error' ? '#f87171' : '#cbd5e1';
    c.fillText(s.run ? phaseLabel(s.run).slice(0, 64) : 'Choose an environment, enter a request, pick a mode.', 32, 690);
    const run = s.run;
    if (!run) return this.flush();
    const tile = 228, ty = 720;
    for (let i = 0; i < 4; i++) {
      const x = 32 + i * (tile + 12);
      let img: HTMLImageElement | null = null;
      let pickable = false, chosen = false, label = '';
      if (run.kind === 'genai') {
        const slot = run.images[i];
        if (!run.augmentedPrompt) continue;
        if (slot.status === 'done') {
          img = this.image(slot.value.id, svgDataUrl(slot.value.svg));
          pickable = run.phase === 'selecting';
          chosen = run.image1?.id === slot.value.id;
        } else label = slot.status === 'pending' ? '…' : 'failed';
      } else {
        const t = run.thumbnails?.[i];
        if (!t) { if (run.phase === 'searching') label = '…'; else continue; }
        else {
          img = this.image(t.id, t.thumbnailUrl);
          pickable = run.phase === 'selecting';
          chosen = run.thumbnail?.id === t.id;
          label = t.name;
        }
      }
      const key = `tile:${i}`;
      c.fillStyle = chosen ? '#3b82f6' : this.hoverKey === key && pickable ? '#64748b' : '#1f2430';
      c.beginPath(); c.roundRect(x - 4, ty - 4, tile + 8, tile + 8, 14); c.fill();
      c.fillStyle = '#fff'; c.fillRect(x, ty, tile, tile);
      if (img) c.drawImage(img, x, ty, tile, tile);
      if (label) {
        c.fillStyle = img ? 'rgba(0,0,0,0.6)' : '#333'; c.textAlign = 'center';
        if (img) c.fillRect(x, ty + tile - 36, tile, 36);
        c.fillStyle = img ? '#fff' : '#333'; c.font = '22px system-ui, sans-serif';
        c.fillText(label.slice(0, 18), x + tile / 2, img ? ty + tile - 18 : ty + tile / 2);
      }
      if (pickable) this.regions.push({ x, y: ty, w: tile, h: tile, key, enabled: true,
        act: () => (run.kind === 'genai' ? this.proc.selectImage(i) : this.proc.selectThumbnail(i)) });
    }
    if (run.kind === 'genai' && run.image2) {
      const img = this.image(run.image2.id, svgDataUrl(run.image2.svg));
      c.fillStyle = '#94a3b8'; c.textAlign = 'left'; c.font = '24px system-ui, sans-serif';
      c.fillText('Background removed →', 32, 1000);
      if (img) c.drawImage(img, 300, 966, 140, 140);
    }
    if (busy || run.phase === 'selecting') this.button(W - 232, 980, 200, 60, 'cancel', 'cancel', () => this.proc.cancel());
    this.flush();
  }

  private flush() { this.texture.needsUpdate = true; }
}
