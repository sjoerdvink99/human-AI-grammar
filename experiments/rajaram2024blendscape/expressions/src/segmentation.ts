// P1 tool_1 extract: video_feeds_1* -> participants_1* + video_backgrounds_1*
// Person segmentation with MediaPipe's selfie segmenter (demo feeds use their own matte).
import { FilesetResolver, ImageSegmenter } from '@mediapipe/tasks-vision';
import { FEED_H, FEED_W, type Background, type Feed, type Participant } from './types';

let fileset: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>> | null = null;

async function createSegmenter(): Promise<ImageSegmenter> {
  fileset ??= await FilesetResolver.forVisionTasks('/mediapipe');
  const opts = (delegate: 'GPU' | 'CPU') => ({
    baseOptions: { modelAssetPath: '/models/selfie_segmenter.tflite', delegate },
    runningMode: 'VIDEO' as const,
    outputConfidenceMasks: true,
    outputCategoryMask: false,
  });
  try {
    return await ImageSegmenter.createFromOptions(fileset, opts('GPU'));
  } catch {
    return await ImageSegmenter.createFromOptions(fileset, opts('CPU'));
  }
}

const mk = () => {
  const c = document.createElement('canvas');
  c.width = FEED_W;
  c.height = FEED_H;
  return c;
};

interface Track {
  feed: Feed;
  frame: HTMLCanvasElement;
  mask: HTMLCanvasElement; // white = person
  participant: Participant;
  segmenter?: ImageSegmenter;
  lastTs: number;
  tick: number;
  staticDone?: boolean;
}

function drawCover(ctx: CanvasRenderingContext2D, src: Feed['source']) {
  const sw = (src as HTMLVideoElement).videoWidth || (src as HTMLImageElement).naturalWidth || src.width;
  const sh = (src as HTMLVideoElement).videoHeight || (src as HTMLImageElement).naturalHeight || src.height;
  if (!sw || !sh) return;
  const s = Math.max(FEED_W / sw, FEED_H / sh);
  const w = sw * s;
  const h = sh * s;
  ctx.drawImage(src, (FEED_W - w) / 2, (FEED_H - h) / 2, w, h);
}

/** Runs segmentation for every feed each animation frame and keeps participants live. */
export class ParticipantExtractor {
  private tracks = new Map<string, Track>();
  private raf = 0;
  onChange?: () => void;

  async add(feed: Feed) {
    const t: Track = {
      feed,
      frame: mk(),
      mask: mk(),
      participant: { id: feed.id, name: feed.name, cutout: mk(), bbox: { x: 0.25, y: 0.2, w: 0.5, h: 0.8 } },
      lastTs: 0,
      tick: 0,
    };
    if (!feed.matte) t.segmenter = await createSegmenter();
    this.tracks.set(feed.id, t);
    if (!this.raf) this.loop();
    this.onChange?.();
  }

  remove(id: string) {
    const t = this.tracks.get(id);
    t?.feed.stop?.();
    t?.segmenter?.close();
    this.tracks.delete(id);
    this.onChange?.();
  }

  get participants(): Participant[] {
    return [...this.tracks.values()].map((t) => t.participant);
  }

  get feeds(): Feed[] {
    return [...this.tracks.values()].map((t) => t.feed);
  }

  private last = 0;
  private loop = (now = performance.now()) => {
    // ~20 fps is enough for meeting video and keeps the main thread free
    if (now - this.last >= 50) {
      this.last = now;
      for (const t of this.tracks.values()) this.step(t);
    }
    this.raf = requestAnimationFrame(this.loop);
  };

  private step(t: Track) {
    const fctx = t.frame.getContext('2d')!;
    const mctx = t.mask.getContext('2d', { willReadFrequently: true })!;
    const isStatic = t.feed.kind === 'image';
    if (isStatic && t.staticDone) return;
    fctx.clearRect(0, 0, FEED_W, FEED_H);
    drawCover(fctx, t.feed.source);

    if (t.feed.matte) {
      mctx.clearRect(0, 0, FEED_W, FEED_H);
      mctx.drawImage(t.feed.matte, 0, 0);
    } else if (t.segmenter) {
      const now = Math.max(performance.now(), t.lastTs + 1);
      t.lastTs = now;
      const result = t.segmenter.segmentForVideo(t.frame, now);
      const m = result.confidenceMasks?.[0];
      if (m) {
        const data = m.getAsFloat32Array();
        const img = mctx.createImageData(m.width, m.height);
        for (let i = 0; i < data.length; i++) {
          const a = Math.max(0, Math.min(255, (data[i] - 0.3) * 2.5 * 255));
          img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = 255;
          img.data[i * 4 + 3] = a;
        }
        mctx.clearRect(0, 0, FEED_W, FEED_H);
        if (m.width !== FEED_W || m.height !== FEED_H) {
          const tmp = document.createElement('canvas');
          tmp.width = m.width;
          tmp.height = m.height;
          tmp.getContext('2d')!.putImageData(img, 0, 0);
          mctx.drawImage(tmp, 0, 0, FEED_W, FEED_H);
        } else mctx.putImageData(img, 0, 0);
      }
      result.close();
    }

    // cut-out = frame masked by person alpha
    const cctx = t.participant.cutout.getContext('2d')!;
    cctx.globalCompositeOperation = 'source-over';
    cctx.clearRect(0, 0, FEED_W, FEED_H);
    cctx.drawImage(t.mask, 0, 0);
    cctx.globalCompositeOperation = 'source-in';
    cctx.drawImage(t.frame, 0, 0);
    cctx.globalCompositeOperation = 'source-over';

    if (t.tick++ % 15 === 0) t.participant.bbox = maskBBox(mctx);
    if (isStatic) t.staticDone = true;
  }

  /** Snapshot each feed with the person removed: video_backgrounds_1 (hole painted magenta). */
  captureBackgrounds(): (Background & { hole: HTMLCanvasElement })[] {
    return [...this.tracks.values()].map((t) => {
      const hole = mk();
      const h = hole.getContext('2d')!;
      // dilate the person mask so no fringe remains
      h.filter = 'blur(6px)';
      for (const [dx, dy] of [[0, 0], [8, 0], [-8, 0], [0, 8], [0, -8]]) h.drawImage(t.mask, dx, dy);
      h.filter = 'none';
      const out = mk();
      const o = out.getContext('2d')!;
      o.drawImage(t.frame, 0, 0);
      o.globalCompositeOperation = 'destination-out';
      o.drawImage(hole, 0, 0);
      o.globalCompositeOperation = 'destination-over';
      o.fillStyle = '#ff00ff';
      o.fillRect(0, 0, FEED_W, FEED_H);
      return { participantId: t.feed.id, image: out.toDataURL('image/png'), version: 1 as const, hole };
    });
  }
}

function maskBBox(ctx: CanvasRenderingContext2D) {
  const { data } = ctx.getImageData(0, 0, FEED_W, FEED_H);
  let x0 = FEED_W, y0 = FEED_H, x1 = 0, y1 = 0;
  for (let y = 0; y < FEED_H; y += 4)
    for (let x = 0; x < FEED_W; x += 4)
      if (data[(y * FEED_W + x) * 4 + 3] > 128) {
        if (x < x0) x0 = x;
        if (y < y0) y0 = y;
        if (x > x1) x1 = x;
        if (y > y1) y1 = y;
      }
  if (x1 <= x0) return { x: 0.25, y: 0.2, w: 0.5, h: 0.8 };
  return { x: x0 / FEED_W, y: y0 / FEED_H, w: (x1 - x0) / FEED_W, h: (y1 - y0) / FEED_H };
}
