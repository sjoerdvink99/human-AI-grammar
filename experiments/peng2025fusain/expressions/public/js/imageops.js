// Deterministic tool steps (tool_1, tool_2) on ImageData-like objects {data, width, height}.
// Pure functions: run in the browser and in node tests.

export function makeImage(width, height, fill = [0, 0, 0, 255]) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set(fill, i);
  return { data, width, height };
}

export function crop(img, { x, y, w, h }) {
  x = Math.max(0, Math.floor(x));
  y = Math.max(0, Math.floor(y));
  w = Math.max(1, Math.min(img.width - x, Math.floor(w)));
  h = Math.max(1, Math.min(img.height - y, Math.floor(h)));
  const out = makeImage(w, h);
  for (let r = 0; r < h; r++) {
    const s = ((y + r) * img.width + x) * 4;
    out.data.set(img.data.subarray(s, s + w * 4), r * w * 4);
  }
  return out;
}

export function pointInPolygon(px, py, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** tool_1 extract (process 2): object_region (polygon in image px) -> object (RGBA cut-out). */
export function extractObject(img, polygon) {
  if (!polygon || polygon.length < 3) throw new Error('object region needs at least 3 points');
  const xs = polygon.map((p) => p[0]);
  const ys = polygon.map((p) => p[1]);
  const box = {
    x: Math.max(0, Math.floor(Math.min(...xs))),
    y: Math.max(0, Math.floor(Math.min(...ys))),
  };
  box.w = Math.min(img.width, Math.ceil(Math.max(...xs))) - box.x;
  box.h = Math.min(img.height, Math.ceil(Math.max(...ys))) - box.y;
  if (box.w < 2 || box.h < 2) throw new Error('object region is too small');
  const out = crop(img, box);
  for (let r = 0; r < out.height; r++) {
    for (let c = 0; c < out.width; c++) {
      if (!pointInPolygon(box.x + c + 0.5, box.y + r + 0.5, polygon)) out.data[(r * out.width + c) * 4 + 3] = 0;
    }
  }
  return out;
}

/** tool_1 extract (process 4): texture_region (rect) -> texture tile, mirrored so it repeats seamlessly. */
export function extractTexture(img, rect) {
  const t = crop(img, rect);
  const out = makeImage(t.width * 2, t.height * 2);
  for (let r = 0; r < out.height; r++) {
    for (let c = 0; c < out.width; c++) {
      const sc = c < t.width ? c : 2 * t.width - 1 - c;
      const sr = r < t.height ? r : 2 * t.height - 1 - r;
      out.data.set(t.data.subarray((sr * t.width + sc) * 4, (sr * t.width + sc) * 4 + 4), (r * out.width + c) * 4);
    }
  }
  return out;
}

const hex = (r, g, b) => '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');

/** tool_2 extract (process 3): color_region pixels -> colors* (k-means palette, sorted by share). */
export function extractPalette(img, k = 6, iterations = 12) {
  const px = [];
  const step = Math.max(1, Math.floor((img.width * img.height) / 5000));
  for (let i = 0; i < img.width * img.height; i += step) {
    if (img.data[i * 4 + 3] < 128) continue;
    px.push([img.data[i * 4], img.data[i * 4 + 1], img.data[i * 4 + 2]]);
  }
  if (!px.length) return [];
  const d2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  // deterministic k-means++ style init: farthest-point
  const centers = [px[Math.floor(px.length / 2)].slice()];
  while (centers.length < Math.min(k, px.length)) {
    let best = null;
    let bestD = -1;
    for (const p of px) {
      const d = Math.min(...centers.map((c) => d2(p, c)));
      if (d > bestD) {
        bestD = d;
        best = p;
      }
    }
    if (bestD <= 0) break;
    centers.push(best.slice());
  }
  let assign = new Array(px.length).fill(0);
  for (let it = 0; it < iterations; it++) {
    const sums = centers.map(() => [0, 0, 0, 0]);
    px.forEach((p, i) => {
      let bi = 0;
      let bd = Infinity;
      centers.forEach((c, ci) => {
        const d = d2(p, c);
        if (d < bd) {
          bd = d;
          bi = ci;
        }
      });
      assign[i] = bi;
      const s = sums[bi];
      s[0] += p[0];
      s[1] += p[1];
      s[2] += p[2];
      s[3]++;
    });
    sums.forEach((s, ci) => {
      if (s[3]) centers[ci] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]];
    });
  }
  const counts = centers.map(() => 0);
  assign.forEach((a) => counts[a]++);
  return centers
    .map((c, i) => ({ r: Math.round(c[0]), g: Math.round(c[1]), b: Math.round(c[2]), hex: hex(...c), share: counts[i] / px.length }))
    .filter((c) => c.share > 0)
    .sort((a, b) => b.share - a.share);
}

function gray(img) {
  const g = new Float32Array(img.width * img.height);
  for (let i = 0; i < g.length; i++) {
    const a = img.data[i * 4 + 3] / 255;
    // composite on white so transparent areas read as background
    const r = img.data[i * 4] * a + 255 * (1 - a);
    const gg = img.data[i * 4 + 1] * a + 255 * (1 - a);
    const b = img.data[i * 4 + 2] * a + 255 * (1 - a);
    g[i] = 0.299 * r + 0.587 * gg + 0.114 * b;
  }
  return g;
}

function blur(src, w, h, radius) {
  // separable box blur, three passes approximates gaussian
  let a = Float32Array.from(src);
  let b = new Float32Array(a.length);
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let s = 0;
        let n = 0;
        for (let k = -radius; k <= radius; k++) {
          const xx = x + k;
          if (xx >= 0 && xx < w) {
            s += a[y * w + xx];
            n++;
          }
        }
        b[y * w + x] = s / n;
      }
    }
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let s = 0;
        let n = 0;
        for (let k = -radius; k <= radius; k++) {
          const yy = y + k;
          if (yy >= 0 && yy < h) {
            s += b[yy * w + x];
            n++;
          }
        }
        a[y * w + x] = s / n;
      }
    }
  }
  return a;
}

function sobel(g, w, h) {
  const mag = new Float32Array(w * h);
  const dir = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx = -g[i - w - 1] - 2 * g[i - 1] - g[i + w - 1] + g[i - w + 1] + 2 * g[i + 1] + g[i + w + 1];
      const gy = -g[i - w - 1] - 2 * g[i - w] - g[i - w + 1] + g[i + w - 1] + 2 * g[i + w] + g[i + w + 1];
      mag[i] = Math.hypot(gx, gy);
      dir[i] = Math.atan2(gy, gx);
    }
  }
  return { mag, dir };
}

function grayToImage(v, w, h) {
  const out = makeImage(w, h);
  for (let i = 0; i < v.length; i++) {
    const c = Math.max(0, Math.min(255, v[i]));
    out.data[i * 4] = out.data[i * 4 + 1] = out.data[i * 4 + 2] = c;
  }
  return out;
}

/** color_control: coarse block-averaged colour layout. */
export function colorControl(img, block = 32) {
  const { width: w, height: h } = img;
  const out = makeImage(w, h);
  for (let by = 0; by < h; by += block) {
    for (let bx = 0; bx < w; bx += block) {
      let r = 0, g = 0, b = 0, n = 0;
      for (let y = by; y < Math.min(h, by + block); y++) {
        for (let x = bx; x < Math.min(w, bx + block); x++) {
          const i = (y * w + x) * 4;
          const a = img.data[i + 3] / 255;
          r += img.data[i] * a + 255 * (1 - a);
          g += img.data[i + 1] * a + 255 * (1 - a);
          b += img.data[i + 2] * a + 255 * (1 - a);
          n++;
        }
      }
      for (let y = by; y < Math.min(h, by + block); y++) {
        for (let x = bx; x < Math.min(w, bx + block); x++) out.data.set([r / n, g / n, b / n, 255], (y * w + x) * 4);
      }
    }
  }
  return out;
}

/** edge_control: Canny-like thin binary edges, white on black. */
export function edgeControl(img, { highRatio = 0.25, lowRatio = 0.4, minHigh = 16 } = {}) {
  const { width: w, height: h } = img;
  const { mag, dir } = sobel(blur(gray(img), w, h, 1), w, h);
  // thresholds relative to the strongest gradient, so low-contrast canvases still yield edges
  let maxMag = 0;
  for (const v of mag) if (v > maxMag) maxMag = v;
  const high = Math.max(minHigh, highRatio * maxMag);
  const low = lowRatio * high;
  const thin = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const a = ((dir[i] * 180) / Math.PI + 180) % 180;
      let o = 1;
      if (a >= 22.5 && a < 67.5) o = w + 1;
      else if (a >= 67.5 && a < 112.5) o = w;
      else if (a >= 112.5 && a < 157.5) o = w - 1;
      if (mag[i] >= mag[i - o] && mag[i] >= mag[i + o]) thin[i] = mag[i];
    }
  }
  const edge = new Float32Array(w * h);
  const stack = [];
  for (let i = 0; i < thin.length; i++) if (thin[i] >= high) {
    edge[i] = 255;
    stack.push(i);
  }
  while (stack.length) {
    const i = stack.pop();
    for (const o of [-w - 1, -w, -w + 1, -1, 1, w - 1, w, w + 1]) {
      const j = i + o;
      if (j >= 0 && j < thin.length && !edge[j] && thin[j] >= low) {
        edge[j] = 255;
        stack.push(j);
      }
    }
  }
  return grayToImage(edge, w, h);
}

/** softedge_control: blurred, normalised gradient magnitude (HED-like soft boundaries). */
export function softEdgeControl(img) {
  const { width: w, height: h } = img;
  const { mag } = sobel(blur(gray(img), w, h, 2), w, h);
  let max = 1;
  for (const v of mag) if (v > max) max = v;
  const norm = mag.map((v) => 255 * Math.pow(v / max, 0.6));
  return grayToImage(blur(norm, w, h, 1), w, h);
}

/** tool_1 decompose (processes 7 and 9). */
export function decompose(img, { withImage = true, withSoftEdge = true } = {}) {
  const out = { color_control: colorControl(img), edge_control: edgeControl(img) };
  if (withImage) out.image_input = img;
  if (withSoftEdge) out.softedge_control = softEdgeControl(img);
  return out;
}

/** tool_1 translate (process 8): generation_regions (rects) -> binary mask, white = regenerate. */
export function regionsToMask(width, height, regions) {
  const out = makeImage(width, height);
  for (const r of regions) {
    const x0 = Math.max(0, Math.floor(Math.min(r.x, r.x + r.w)));
    const y0 = Math.max(0, Math.floor(Math.min(r.y, r.y + r.h)));
    const x1 = Math.min(width, Math.ceil(Math.max(r.x, r.x + r.w)));
    const y1 = Math.min(height, Math.ceil(Math.max(r.y, r.y + r.h)));
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) out.data.set([255, 255, 255, 255], (y * width + x) * 4);
  }
  return out;
}
