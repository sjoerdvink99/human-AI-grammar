/**
 * [tool_2 extract] for P3 (r6 -> r7*): split the selected region of a
 * reference image into colour-coherent segments, each returned as a
 * transparent cut-out cropped to its bounding box.
 */
import { cropRegion } from "./extract";
import { kmeans, majority, type RGB } from "./kmeans";
import { loadImage, makeCanvas, type Rect } from "./raster";

export interface Segment {
  id: string;
  dataUrl: string;
  w: number;
  h: number;
  /** share of the region covered */
  coverage: number;
  color: string;
}

export async function segmentRegion(src: string, rect: Rect, k = 4): Promise<Segment[]> {
  const crop = await cropRegion(src, rect);
  const img = await loadImage(crop.dataUrl);
  const { w, h } = crop;
  // cluster on a downsampled copy for speed, then upsample the labels
  const scale = Math.min(1, 160 / Math.max(w, h));
  const sw = Math.max(1, Math.round(w * scale));
  const sh = Math.max(1, Math.round(h * scale));
  const small = makeCanvas(sw, sh);
  small.ctx.drawImage(img, 0, 0, sw, sh);
  const sd = small.ctx.getImageData(0, 0, sw, sh).data;
  const px: RGB[] = [];
  for (let i = 0; i < sw * sh; i++) px.push([sd[i * 4], sd[i * 4 + 1], sd[i * 4 + 2]]);
  const { centers, assign } = kmeans(px, k);
  const labels = majority(majority(assign, sw, sh, centers.length), sw, sh, centers.length);

  const full = makeCanvas(w, h);
  full.ctx.drawImage(img, 0, 0);
  const fd = full.ctx.getImageData(0, 0, w, h);
  const out: Segment[] = [];
  for (let j = 0; j < centers.length; j++) {
    let minX = w,
      minY = h,
      maxX = -1,
      maxY = -1,
      count = 0;
    const mask = new Uint8Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const lx = Math.min(sw - 1, Math.floor(x * scale));
        const ly = Math.min(sh - 1, Math.floor(y * scale));
        if (labels[ly * sw + lx] === j) {
          mask[y * w + x] = 1;
          count++;
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      }
    const coverage = count / (w * h);
    if (coverage < 0.02) continue;
    const bw = maxX - minX + 1,
      bh = maxY - minY + 1;
    const seg = makeCanvas(bw, bh);
    const sdat = seg.ctx.createImageData(bw, bh);
    for (let y = 0; y < bh; y++)
      for (let x = 0; x < bw; x++) {
        const si = (minY + y) * w + (minX + x);
        if (!mask[si]) continue;
        const di = (y * bw + x) * 4;
        sdat.data[di] = fd.data[si * 4];
        sdat.data[di + 1] = fd.data[si * 4 + 1];
        sdat.data[di + 2] = fd.data[si * 4 + 2];
        sdat.data[di + 3] = fd.data[si * 4 + 3];
      }
    seg.ctx.putImageData(sdat, 0, 0);
    const c = centers[j].map(Math.round);
    out.push({ id: `seg-${j}`, dataUrl: seg.c.toDataURL("image/png"), w: bw, h: bh, coverage, color: `rgb(${c[0]},${c[1]},${c[2]})` });
  }
  return out.sort((a, b) => b.coverage - a.coverage);
}
