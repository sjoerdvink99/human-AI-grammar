import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import type { World } from '../scene/world';
import type { CameraRig, CameraSet } from '../camera/cameras';

const W = 1280;
const H = 720;
const TW = 256;
const TH = 144;

/**
 * tool_1 translate: camera record → rendered view (view_n, producer_view_n, mixed_reality_view_1).
 * A single offscreen WebGL renderer draws every virtual camera; results are copied into 2D canvases
 * (Preview, Program, thumbnails) that the UI, the VR monitor panel and the recorder use.
 */
export class Views {
  readonly renderer: THREE.WebGLRenderer;
  private composer: EffectComposer;
  private renderPass: RenderPass;
  private bokeh: BokehPass;

  /** view — the operated camera's perspective */
  readonly preview = makeCanvas(W / 2, H / 2);
  /** producer_view — the final output feed */
  readonly program = makeCanvas(W, H);
  readonly thumbs = new Map<string, HTMLCanvasElement>();
  private thumbCursor = 0;

  /** webcam_view used by mixed-reality cameras (process 12) */
  webcam: HTMLVideoElement | HTMLImageElement | null = null;
  /** depth of field on/off globally */
  dof = true;

  /** program transition state (process 8/9) */
  private programCam: string;
  private previousCam: string | null = null;
  private fadeStart = 0;
  private fadeDur = 0;
  private listeners = new Set<(id: string, reason: string) => void>();

  constructor(private world: World, private cameras: CameraSet) {
    const canvas = document.createElement('canvas');
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(W, H, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    const any = cameras.operated.three;
    this.composer = new EffectComposer(this.renderer);
    this.composer.setPixelRatio(1);
    this.composer.setSize(W, H);
    this.renderPass = new RenderPass(world.scene, any);
    this.bokeh = new BokehPass(world.scene, any, { focus: 8, aperture: 0, maxblur: 0.012 });
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bokeh);
    this.composer.addPass(new OutputPass());
    this.programCam = cameras.operatedId;
  }

  get programId() {
    return this.programCam;
  }

  /** Switch the producer output (cut or fade). */
  cutTo(id: string, reason: string, transition: 'cut' | 'fade' = 'cut', fadeDuration = 0.6) {
    if (!this.cameras.get(id) || id === this.programCam) return;
    this.previousCam = transition === 'fade' ? this.programCam : null;
    this.fadeStart = performance.now() / 1000;
    this.fadeDur = fadeDuration;
    this.programCam = id;
    for (const l of this.listeners) l(id, reason);
  }

  onProgramChange(fn: (id: string, reason: string) => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  thumb(id: string) {
    let c = this.thumbs.get(id);
    if (!c) {
      c = makeCanvas(TW, TH);
      this.thumbs.set(id, c);
    }
    return c;
  }

  /** Render one camera into a 2D context at (w,h). */
  private draw(rig: CameraRig, ctx: CanvasRenderingContext2D, w: number, h: number, alpha = 1, highQuality = true) {
    const r = this.renderer;
    const cam = rig.three;
    const mr = rig.record.kind === 'mixed-reality';
    ctx.save();
    ctx.globalAlpha = alpha;
    if (mr) {
      // mixed_reality_view: webcam image + virtual objects on a transparent background
      if (this.webcam && sourceReady(this.webcam)) drawCover(ctx, this.webcam, w, h);
      else {
        ctx.fillStyle = '#111';
        ctx.fillRect(0, 0, w, h);
      }
      const bg = this.world.scene.background;
      const fog = this.world.scene.fog;
      this.world.scene.background = null;
      this.world.scene.fog = null;
      this.world.environment.visible = false;
      r.setClearColor(0x000000, 0);
      r.setViewport(0, 0, w, h);
      r.setScissorTest(false);
      r.clear();
      r.render(this.world.scene, cam);
      this.world.scene.background = bg;
      this.world.scene.fog = fog;
      this.world.environment.visible = true;
      ctx.drawImage(r.domElement, 0, H - h, w, h, 0, 0, w, h);
    } else if (highQuality && this.dof && rig.record.aperture > 0) {
      this.renderPass.camera = cam;
      this.bokeh.camera = cam;
      const u = this.bokeh.uniforms as Record<string, THREE.IUniform>;
      u['focus'].value = rig.record.focusDistance;
      u['aperture'].value = rig.record.aperture * 0.0005;
      u['maxblur'].value = 0.015;
      u['nearClip'].value = cam.near;
      u['farClip'].value = cam.far;
      r.setViewport(0, 0, W, H);
      this.composer.render();
      ctx.drawImage(r.domElement, 0, 0, W, H, 0, 0, w, h);
    } else {
      r.setViewport(0, 0, w, h);
      r.render(this.world.scene, cam);
      ctx.drawImage(r.domElement, 0, H - h, w, h, 0, 0, w, h);
    }
    ctx.restore();
  }

  /** Called every animation frame. */
  render() {
    const now = performance.now() / 1000;
    const pctx = this.program.getContext('2d')!;
    const progRig = this.cameras.get(this.programCam) ?? this.cameras.operated;
    if (!this.cameras.get(this.programCam)) this.programCam = progRig.record.id;
    const fadeK = this.previousCam ? Math.min(1, (now - this.fadeStart) / Math.max(0.01, this.fadeDur)) : 1;
    const prev = this.previousCam ? this.cameras.get(this.previousCam) : undefined;
    if (prev && fadeK < 1) {
      this.draw(prev, pctx, W, H, 1);
      this.draw(progRig, pctx, W, H, fadeK);
    } else {
      this.previousCam = null;
      this.draw(progRig, pctx, W, H, 1);
    }

    const vctx = this.preview.getContext('2d')!;
    const op = this.cameras.operated;
    if (op === progRig && !this.previousCam) vctx.drawImage(this.program, 0, 0, this.preview.width, this.preview.height);
    else this.draw(op, vctx, this.preview.width, this.preview.height, 1);

    // thumbnails: two per frame, round-robin
    const rigs = this.cameras.list();
    for (let i = 0; i < Math.min(2, rigs.length); i++) {
      const rig = rigs[this.thumbCursor++ % rigs.length];
      this.draw(rig, this.thumb(rig.record.id).getContext('2d')!, TW, TH, 1, false);
    }
  }
}

function makeCanvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function sourceReady(el: HTMLVideoElement | HTMLImageElement) {
  return el instanceof HTMLVideoElement ? el.readyState >= 2 && el.videoWidth > 0 : el.complete && el.naturalWidth > 0;
}

/** Draw a source cropped to fill w×h (same as CSS object-fit: cover, used by the calibration view). */
export function drawCover(ctx: CanvasRenderingContext2D, el: HTMLVideoElement | HTMLImageElement, w: number, h: number) {
  const sw = el instanceof HTMLVideoElement ? el.videoWidth : el.naturalWidth;
  const sh = el instanceof HTMLVideoElement ? el.videoHeight : el.naturalHeight;
  const s = Math.max(w / sw, h / sh);
  const cw = w / s, ch = h / s;
  ctx.drawImage(el, (sw - cw) / 2, (sh - ch) / 2, cw, ch, 0, 0, w, h);
}
