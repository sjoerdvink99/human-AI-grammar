// tool_7: video clip rendering and montage. Clips are drawn on a 1280×720 canvas; export uses MediaRecorder (WebM).
import type { NarrationSegment, ScriptClip } from '../../../shared/types';
import { STAGE, drawChartFrame, drawSubtitle, type BoundAnimation, type ChartStage, type TimelineEntry } from './animation';
import { captionRect, type AnnotationBox, type NarrativeLayout } from './layout';

/** A composed clip (narrative_clips / visualization_clips item). */
export interface ComposedClip {
  kind: 'narrative' | 'visualization';
  clipId: string;
  label: string;
  duration: number;
  audio: { url: string; at: number }[];
  draw: (ctx: CanvasRenderingContext2D, t: number) => void;
}

export function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => rej(new Error(`Could not load ${url}`));
    img.src = url;
  });
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const out: string[] = [];
  let cur = '';
  for (const w of text.split(/\s+/)) {
    const t = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(t).width > maxW && cur) out.push(cur), (cur = w);
    else cur = t;
  }
  if (cur) out.push(cur);
  return out;
}

const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : 1 - (1 - x) ** 3);

/** Draws one frame of a narrative clip: illustration with motion template + caption in the chosen placement. */
export function drawNarrativeFrame(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  layout: NarrativeLayout,
  clip: ScriptClip,
  narration: NarrationSegment | undefined,
  t: number,
  duration: number,
) {
  const p = Math.min(1, t / duration);
  const f = layout.focus;
  const fx = (f.x + f.w / 2) * STAGE.w, fy = (f.y + f.h / 2) * STAGE.h;
  let z = 1, dx = 0;
  switch (layout.motion) {
    case 'zoom-in': z = 1 + 0.18 * p; break;
    case 'zoom-out': z = 1.18 - 0.18 * p; break;
    case 'pan-left': z = 1.15; dx = 60 - 120 * p; break;
    case 'pan-right': z = 1.15; dx = -60 + 120 * p; break;
  }
  ctx.save();
  ctx.fillStyle = '#0b1020';
  ctx.fillRect(0, 0, STAGE.w, STAGE.h);
  ctx.translate(fx + dx, fy);
  ctx.scale(z, z);
  ctx.translate(-fx, -fy);
  // cover-fit
  const s = Math.max(STAGE.w / img.naturalWidth, STAGE.h / img.naturalHeight) || 1;
  const w = (img.naturalWidth || STAGE.w) * s, h = (img.naturalHeight || STAGE.h) * s;
  ctx.drawImage(img, (STAGE.w - w) / 2, (STAGE.h - h) / 2, w, h);
  ctx.restore();

  const r = captionRect(layout.caption);
  const a = ease((t - 0.3) / 0.7);
  const rx = r.x * STAGE.w, ry = r.y * STAGE.h, rw = r.w * STAGE.w, rh = r.h * STAGE.h;
  ctx.save();
  ctx.globalAlpha = a;
  const grad = layout.caption.endsWith('panel')
    ? ctx.createLinearGradient(layout.caption === 'left-panel' ? rx : rx + rw, 0, layout.caption === 'left-panel' ? rx + rw : rx, 0)
    : ctx.createLinearGradient(0, layout.caption === 'top-band' ? ry : ry + rh, 0, layout.caption === 'top-band' ? ry + rh : ry);
  grad.addColorStop(0, 'rgba(8,12,28,0.88)');
  grad.addColorStop(1, 'rgba(8,12,28,0.55)');
  ctx.fillStyle = grad;
  ctx.fillRect(rx, ry, rw, rh);
  const pad = 36;
  const maxW = rw - pad * 2;
  ctx.fillStyle = '#fbbf24';
  ctx.font = '700 20px Inter, Helvetica, sans-serif';
  let y = ry + pad + 14;
  ctx.fillText(clip.heading.toUpperCase(), rx + pad, y);
  ctx.fillStyle = '#ffffff';
  ctx.font = `700 ${layout.caption.endsWith('panel') ? 34 : 38}px Inter, Helvetica, sans-serif`;
  for (const line of wrap(ctx, clip.caption, maxW)) {
    y += 44;
    ctx.fillText(line, rx + pad, y);
  }
  ctx.restore();
  if (t > 0.3) drawSubtitleSafe(ctx, narration, clip.narration, t - 0.3, layout);
}

function drawSubtitleSafe(ctx: CanvasRenderingContext2D, seg: NarrationSegment | undefined, text: string, lt: number, layout: NarrativeLayout) {
  // subtitles sit at the bottom; when the caption band is at the bottom they move to the top
  if (layout.caption === 'bottom-band') {
    ctx.save();
    ctx.translate(0, -(STAGE.h - 110));
    drawSubtitle(ctx, seg, text, lt);
    ctx.restore();
  } else drawSubtitle(ctx, seg, text, lt);
}

/** [tool_7 compose] for process 11 */
export async function composeNarrativeClip(
  clip: ScriptClip,
  imageUrl: string,
  layout: NarrativeLayout,
  narration: NarrationSegment | undefined,
): Promise<ComposedClip> {
  const img = await loadImage(imageUrl);
  const duration = Math.max(3.5, (narration?.duration ?? clip.narration.split(/\s+/).length * 0.4) + 1.2);
  return {
    kind: 'narrative',
    clipId: clip.id,
    label: `${clip.heading} — narrative`,
    duration,
    audio: narration?.url ? [{ url: narration.url, at: 0.3 }] : [],
    draw: (ctx, t) => drawNarrativeFrame(ctx, img, layout, clip, narration, t, duration),
  };
}

/** [tool_7 compose] for process 12 */
export function composeVisualizationClip(
  clip: ScriptClip,
  st: ChartStage,
  bound: BoundAnimation[],
  timeline: { entries: TimelineEntry[]; total: number },
  boxes: AnnotationBox[],
): ComposedClip {
  return {
    kind: 'visualization',
    clipId: clip.id,
    label: `${clip.heading} — chart`,
    duration: timeline.total,
    audio: timeline.entries.filter((e) => e.segment?.url).map((e) => ({ url: e.segment!.url!, at: e.start })),
    draw: (ctx, t) => drawChartFrame(ctx, st, clip.heading, bound, timeline.entries, boxes, t),
  };
}

/** Title card at the start of the montage. */
export function titleClip(title: string, company: string): ComposedClip {
  return {
    kind: 'narrative',
    clipId: 'title',
    label: 'Title',
    duration: 2.5,
    audio: [],
    draw: (ctx, t) => {
      ctx.fillStyle = '#0b1020';
      ctx.fillRect(0, 0, STAGE.w, STAGE.h);
      ctx.globalAlpha = ease(t / 0.8);
      ctx.fillStyle = '#fbbf24';
      ctx.font = '700 26px Inter, Helvetica, sans-serif';
      ctx.fillText(company.toUpperCase(), 90, 300);
      ctx.fillStyle = '#fff';
      ctx.font = '800 54px Inter, Helvetica, sans-serif';
      wrap(ctx, title, 1100).forEach((l, i) => ctx.fillText(l, 90, 370 + i * 64));
      ctx.globalAlpha = 1;
    },
  };
}

/** Montage player: plays a sequence of clips on a canvas with their narration audio; can record to WebM. */
export class MontagePlayer {
  private raf = 0;
  private audioCtx: AudioContext | null = null;
  private sources: AudioBufferSourceNode[] = [];
  private buffers = new Map<string, AudioBuffer>();
  private finish: (() => void) | null = null;
  onTime?: (t: number, total: number) => void;

  constructor(private canvas: HTMLCanvasElement, public clips: ComposedClip[]) {}

  get total() {
    return this.clips.reduce((s, c) => s + c.duration, 0);
  }

  drawAt(t: number) {
    const ctx = this.canvas.getContext('2d')!;
    let acc = 0;
    for (const c of this.clips) {
      if (t < acc + c.duration || c === this.clips[this.clips.length - 1]) {
        c.draw(ctx, Math.min(t - acc, c.duration));
        return;
      }
      acc += c.duration;
    }
  }

  private async decodeAll(ac: AudioContext) {
    for (const c of this.clips)
      for (const a of c.audio)
        if (!this.buffers.has(a.url)) {
          const buf = await (await fetch(a.url)).arrayBuffer();
          this.buffers.set(a.url, await ac.decodeAudioData(buf));
        }
  }

  async play(opts: { from?: number; record?: boolean } = {}): Promise<Blob | null> {
    this.stop();
    const ac = new AudioContext();
    this.audioCtx = ac;
    await ac.resume().catch(() => undefined);
    await this.decodeAll(ac);
    const dest = opts.record ? ac.createMediaStreamDestination() : null;
    const from = opts.from ?? 0;
    const t0 = ac.currentTime + 0.15;
    let acc = 0;
    for (const c of this.clips) {
      for (const a of c.audio) {
        const at = acc + a.at - from;
        const buf = this.buffers.get(a.url)!;
        if (at + buf.duration < 0) continue;
        const src = ac.createBufferSource();
        src.buffer = buf;
        src.connect(dest ?? ac.destination);
        if (dest) src.connect(ac.destination);
        src.start(t0 + Math.max(0, at), Math.max(0, -at));
        this.sources.push(src);
      }
      acc += c.duration;
    }
    let recorder: MediaRecorder | null = null;
    const chunks: Blob[] = [];
    if (dest) {
      const stream = new MediaStream([...this.canvas.captureStream(30).getVideoTracks(), ...dest.stream.getAudioTracks()]);
      const mime = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'].find((m) => MediaRecorder.isTypeSupported(m));
      recorder = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 6_000_000 } : undefined);
      recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      recorder.start(250);
    }
    const total = this.total;
    // visuals follow the wall clock (the audio clock may not advance without an output device)
    const wall0 = performance.now() + (t0 - ac.currentTime) * 1000;
    return new Promise((resolve) => {
      let done = false;
      const end = (completed: boolean) => {
        if (done) return;
        done = true;
        this.finish = null;
        if (recorder && recorder.state !== 'inactive') {
          recorder.onstop = () => resolve(completed ? new Blob(chunks, { type: recorder!.mimeType }) : null);
          recorder.stop();
        } else resolve(null);
      };
      this.finish = () => end(false);
      const tick = () => {
        const t = from + Math.max(0, (performance.now() - wall0) / 1000);
        this.drawAt(Math.min(t, total));
        this.onTime?.(Math.min(t, total), total);
        if (t >= total) {
          end(true);
          this.stop();
          return;
        }
        this.raf = requestAnimationFrame(tick);
      };
      this.raf = requestAnimationFrame(tick);
    });
  }

  stop() {
    cancelAnimationFrame(this.raf);
    this.finish?.();
    this.sources.forEach((s) => {
      try { s.stop(); } catch { /* already stopped */ }
    });
    this.sources = [];
    const ac = this.audioCtx;
    this.audioCtx = null;
    ac?.close();
  }
}
