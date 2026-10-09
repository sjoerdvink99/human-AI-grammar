// Process 1, tool_1 extract: separates the person from the video background (deterministic segmentation).
// Uses MediaPipe's selfie segmenter served locally; falls back to an elliptical portrait mask.

import { FilesetResolver, ImageSegmenter } from '@mediapipe/tasks-vision';
import { makeCanvas } from '../imaging';

let segmenterPromise: Promise<ImageSegmenter | null> | null = null;

function getSegmenter(): Promise<ImageSegmenter | null> {
  if (!segmenterPromise) {
    segmenterPromise = (async () => {
      try {
        const fileset = await FilesetResolver.forVisionTasks('/mediapipe-wasm');
        return await ImageSegmenter.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: '/models/selfie_segmenter.tflite' },
          runningMode: 'VIDEO',
          outputConfidenceMasks: true,
          outputCategoryMask: false,
        });
      } catch (e) {
        console.warn('MediaPipe segmenter unavailable, using oval fallback', e);
        return null;
      }
    })();
  }
  return segmenterPromise;
}

let lastTs = 0;

/** Returns a canvas (same size as the frame) whose alpha is the person probability. */
export async function personMask(frame: HTMLCanvasElement): Promise<HTMLCanvasElement> {
  const seg = await getSegmenter();
  const [m, ctx] = makeCanvas(frame.width, frame.height);
  if (!seg) {
    ctx.filter = 'blur(6px)';
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.ellipse(frame.width / 2, frame.height * 0.62, frame.width * 0.2, frame.height * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(frame.width * 0.22, frame.height * 0.78, frame.width * 0.56, frame.height * 0.22);
    return m;
  }
  const ts = Math.max(performance.now(), lastTs + 1);
  lastTs = ts;
  const result = seg.segmentForVideo(frame, ts);
  const masks = result.confidenceMasks ?? [];
  const mask = masks[masks.length - 1];
  if (!mask) return m;
  const data = mask.getAsFloat32Array();
  const [small, sctx] = makeCanvas(mask.width, mask.height);
  const img = sctx.createImageData(mask.width, mask.height);
  for (let i = 0; i < data.length; i++) {
    const a = data[i] < 0.35 ? 0 : data[i] > 0.75 ? 255 : Math.round(((data[i] - 0.35) / 0.4) * 255);
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = 255;
    img.data[i * 4 + 3] = a;
  }
  sctx.putImageData(img, 0, 0);
  result.close();
  ctx.drawImage(small, 0, 0, frame.width, frame.height);
  return m;
}

/** participants_1 item: the frame with everything except the person made transparent. */
export function cutout(frame: HTMLCanvasElement, mask: HTMLCanvasElement): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(frame.width, frame.height);
  ctx.drawImage(frame, 0, 0);
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(mask, 0, 0);
  return c;
}

/** video_backgrounds_1 item: the frame with the (dilated) person region painted magenta, plus the hole mask and its bounding box. */
export function holedBackground(frame: HTMLCanvasElement, mask: HTMLCanvasElement) {
  const W = frame.width, H = frame.height;
  // Dilate: blur the mask and treat any non-trivial alpha as hole.
  const [d, dctx] = makeCanvas(W, H);
  dctx.filter = 'blur(8px)';
  dctx.drawImage(mask, 0, 0);
  dctx.drawImage(mask, 0, 0);
  const md = dctx.getImageData(0, 0, W, H);
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4 + 3;
    const on = md.data[i] > 20;
    md.data[i] = on ? 255 : 0;
    if (on) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  dctx.filter = 'none';
  dctx.putImageData(md, 0, 0);
  const [bg, bctx] = makeCanvas(W, H);
  bctx.drawImage(frame, 0, 0);
  const [mag, mctx] = makeCanvas(W, H);
  mctx.fillStyle = '#ff00ff';
  mctx.fillRect(0, 0, W, H);
  mctx.globalCompositeOperation = 'destination-in';
  mctx.drawImage(d, 0, 0);
  bctx.drawImage(mag, 0, 0);
  const hasHole = x1 >= 0;
  const hole = hasHole ? { x: x0 / W, y: y0 / H, w: (x1 - x0 + 1) / W, h: (y1 - y0 + 1) / H } : null;
  return { background: bg, holeMask: d, hole };
}
