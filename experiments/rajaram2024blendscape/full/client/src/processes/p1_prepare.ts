// Process 1 — Prepare Video Sources.
//   (video_feeds_1)* -> [tool_1 extract] -> (participants_1)* + (video_backgrounds_1)*
//                    -> [model_2 modify]~ -> (participants_1)* + (video_backgrounds_2)*
// Triggered when a participant joins the call.

import { api } from '../api';
import { drawMasked, makeCanvas, svgToCanvas, toJpeg, toPng } from '../imaging';
import { cutout, holedBackground, personMask } from '../media/segmenter';
import { store } from '../store';

const FRAME_W = 480, FRAME_H = 360;

export type LocalSource = { kind: 'webcam' } | { kind: 'file'; file: File };

/** video_feeds_1 item: opens the webcam or a local file as a drawable source. */
async function openSource(src: LocalSource): Promise<{ el: HTMLVideoElement | HTMLImageElement; stop: () => void }> {
  if (src.kind === 'webcam') {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 }, audio: false });
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.srcObject = stream;
    await v.play();
    return { el: v, stop: () => stream.getTracks().forEach((t) => t.stop()) };
  }
  const url = URL.createObjectURL(src.file);
  if (src.file.type.startsWith('video/')) {
    const v = document.createElement('video');
    v.muted = true; v.loop = true; v.playsInline = true; v.src = url;
    await v.play();
    return { el: v, stop: () => { v.pause(); URL.revokeObjectURL(url); } };
  }
  const img = new Image();
  img.src = url;
  await img.decode();
  return { el: img, stop: () => URL.revokeObjectURL(url) };
}

function drawFrame(el: HTMLVideoElement | HTMLImageElement, ctx: CanvasRenderingContext2D) {
  const iw = el instanceof HTMLVideoElement ? el.videoWidth : el.naturalWidth;
  const ih = el instanceof HTMLVideoElement ? el.videoHeight : el.naturalHeight;
  if (!iw || !ih) return false;
  const s = Math.max(FRAME_W / iw, FRAME_H / ih);
  // Cover-fit; for tall sources crop mostly from the bottom so heads are kept.
  const excessY = ih * s - FRAME_H;
  ctx.drawImage(el, (FRAME_W - iw * s) / 2, excessY > 0 ? -excessY * 0.12 : excessY / 2, iw * s, ih * s);
  return true;
}

/** model_2 modify: fills the hole left by the person so the background is usable for environment generation. */
export async function inpaintVideoBackground(frame: HTMLCanvasElement, mask: HTMLCanvasElement): Promise<string> {
  const { background, holeMask, hole } = holedBackground(frame, mask);
  if (!hole) return toPng(frame);
  const svg = await api.inpaintBackground({ background: toJpeg(background, 0.9), hole, width: frame.width, height: frame.height });
  const bx = hole.x * frame.width, by = hole.y * frame.height, bw = hole.w * frame.width, bh = hole.h * frame.height;
  const patch = await svgToCanvas(svg, Math.max(8, Math.round(bw)), Math.max(8, Math.round(bh)));
  const [out, ctx] = makeCanvas(frame.width, frame.height);
  ctx.drawImage(frame, 0, 0);
  const [layer, lctx] = makeCanvas(frame.width, frame.height);
  lctx.drawImage(patch, bx, by, bw, bh);
  const [soft, sctx] = makeCanvas(frame.width, frame.height);
  sctx.filter = 'blur(4px)';
  sctx.drawImage(holeMask, 0, 0);
  sctx.drawImage(holeMask, 0, 0);
  drawMasked(ctx, layer, soft);
  return toPng(out);
}

/** Starts a local participant: live segmentation loop (participants_1) and, once, background preparation (video_backgrounds_2). */
export async function joinAsParticipant(name: string, src: LocalSource): Promise<() => void> {
  const id = `p-${Math.random().toString(36).slice(2, 9)}`;
  const { el, stop } = await openSource(src);
  store.localIds.add(id);
  store.send({ type: 'join', id, name });
  const [frame, fctx] = makeCanvas(FRAME_W, FRAME_H);
  let running = true;
  let tick = 0;
  let prepared = false;

  const prepare = async () => {
    store.setPrep(id, 'Separating person from background…');
    try {
      fctx.clearRect(0, 0, FRAME_W, FRAME_H);
      drawFrame(el, fctx);
      const still = makeCanvas(FRAME_W, FRAME_H);
      still[1].drawImage(frame, 0, 0);
      const mask = await personMask(still[0]);
      store.setPrep(id, 'Filling the area behind the person (model_2)…');
      const png = await inpaintVideoBackground(still[0], mask);
      store.send({ type: 'background', bg: { participantId: id, png } });
      store.setPrep(id, 'ready');
    } catch (e) {
      store.setPrep(id, `failed: ${(e as Error).message}`);
    }
  };

  const loop = async () => {
    if (!running) return;
    fctx.clearRect(0, 0, FRAME_W, FRAME_H);
    if (drawFrame(el, fctx)) {
      const mask = await personMask(frame);
      const cut = cutout(frame, mask);
      store.layers.set(id, cut);
      if (tick++ % 2 === 0) store.send({ type: 'frame', id, data: cut.toDataURL('image/webp', 0.7) });
      if (!prepared && tick > 10) { prepared = true; void prepare(); }
    }
    setTimeout(loop, 66);
  };
  void loop();

  store.reprepare.set(id, () => void prepare());
  return () => { running = false; stop(); };
}

/** Re-runs process 1 for a local participant (e.g. after the camera moved). */
export function reprepare(id: string) {
  store.reprepare.get(id)?.();
}
