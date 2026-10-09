// Deterministic tool steps: tool_1 match, tool_2 select, tool_3 compose, plus palette classification.
import sharp from 'sharp';

const BG = [244, 244, 242];

export function rgbToHsv(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60; if (h < 0) h += 360;
  }
  return { h, s: max ? d / max : 0, v: max };
}

/** Classify an average garment colour into the r8 palette set. */
export function paletteOfColor([r, g, b]) {
  const { h, s, v } = rgbToHsv(r, g, b);
  if (s < 0.25 || v < 0.2) return 'neutral';
  if (s > 0.65 && v > 0.8) return 'bright';
  return h < 75 || h >= 330 ? 'warm' : 'cool';
}

/** Mean colour of non-background pixels; used to tag uploaded catalog items with a palette. */
export async function paletteOfImage(file) {
  const { data, info } = await sharp(file).resize(64, 64, { fit: 'inside' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let n = 0; const sum = [0, 0, 0];
  for (let i = 0; i < data.length; i += info.channels) {
    const px = [data[i], data[i + 1], data[i + 2]];
    if (Math.abs(px[0] - BG[0]) + Math.abs(px[1] - BG[1]) + Math.abs(px[2] - BG[2]) < 30) continue;
    if (px[0] > 245 && px[1] > 245 && px[2] > 245) continue;
    sum[0] += px[0]; sum[1] += px[1]; sum[2] += px[2]; n++;
  }
  if (!n) return 'neutral';
  return paletteOfColor(sum.map((x) => x / n));
}

/**
 * tool_1 match: (r4 category, r8 palette verdict, r5 catalog) -> r9 garment.
 * Exact category + palette first; otherwise same category. Ties go to the least-shown item, then id.
 */
export function tool1Match(r4, r8, r5, usage = {}) {
  const sameCat = r5.filter((c) => c.category === r4);
  if (!sameCat.length) throw new Error(`catalog has no items in category "${r4}"`);
  const exact = sameCat.filter((c) => c.palette === r8);
  const pool = exact.length ? exact : sameCat;
  const pick = [...pool].sort((a, b) => (usage[a.id] || 0) - (usage[b.id] || 0) || a.id.localeCompare(b.id))[0];
  return { item: pick, exactPalette: exact.length > 0 };
}

const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const px = (p, w, h) => [p[0] * w, p[1] * h];

function bboxOf(points) {
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
function unionBox(boxes) {
  const bs = boxes.filter(Boolean);
  return [Math.min(...bs.map((b) => b[0])), Math.min(...bs.map((b) => b[1])), Math.max(...bs.map((b) => b[2])), Math.max(...bs.map((b) => b[3]))];
}
function expand(box, f, w, h) {
  const dx = (box[2] - box[0]) * f, dy = (box[3] - box[1]) * f;
  return [Math.max(0, box[0] - dx), Math.max(0, box[1] - dy), Math.min(w, box[2] + dx), Math.min(h, box[3] + dy)];
}

/** How each garment category maps onto the body (fractions are design choices; see NOTES.md). */
export const FIT = {
  top: { widen: 1.3, hem: (k) => lerp(mid(k.left_hip, k.right_hip), mid(k.left_knee, k.right_knee), 0.08), parts: ['torso', 'left_arm', 'right_arm'] },
  outerwear: { widen: 1.35, hem: (k) => lerp(mid(k.left_hip, k.right_hip), mid(k.left_knee, k.right_knee), 0.3), parts: ['torso', 'left_arm', 'right_arm', 'left_leg', 'right_leg'] },
  dress: { widen: 1.15, hem: (k) => lerp(mid(k.left_hip, k.right_hip), mid(k.left_knee, k.right_knee), 1.05), parts: ['torso', 'left_arm', 'right_arm', 'left_leg', 'right_leg'] },
  bottom: { widen: 1.35, hem: (k) => mid(k.left_ankle, k.right_ankle), parts: ['torso', 'left_leg', 'right_leg'] },
};

/** Fill missing pose joints from body-part boxes (r13) so the selection is always defined. */
export function completePose(r12, r13) {
  const k = { ...r12 };
  const t = r13.torso;
  if (t) {
    const [x0, y0, x1, y1] = t, w = x1 - x0, hgt = y1 - y0;
    k.left_shoulder ??= [x0 + w * 0.12, y0 + hgt * 0.08];
    k.right_shoulder ??= [x1 - w * 0.12, y0 + hgt * 0.08];
    k.left_hip ??= [x0 + w * 0.25, y1];
    k.right_hip ??= [x1 - w * 0.25, y1];
  }
  for (const side of ['left', 'right']) {
    const leg = r13[`${side}_leg`];
    if (leg) {
      k[`${side}_knee`] ??= [(leg[0] + leg[2]) / 2, (leg[1] + leg[3]) / 2];
      k[`${side}_ankle`] ??= [(leg[0] + leg[2]) / 2, leg[3]];
    }
  }
  for (const side of ['left', 'right']) {
    const hip = k[`${side}_hip`];
    if (hip && !k[`${side}_knee`]) k[`${side}_knee`] = [hip[0], hip[1] + 0.2];
    if (k[`${side}_knee`] && !k[`${side}_ankle`]) k[`${side}_ankle`] = [k[`${side}_knee`][0], Math.min(1, k[`${side}_knee`][1] + 0.2)];
  }
  const need = ['left_shoulder', 'right_shoulder', 'left_hip', 'right_hip'];
  const missing = need.filter((n) => !k[n]);
  if (missing.length) throw new Error('cannot place garment: no pose or torso found (' + missing.join(', ') + ')');
  return k;
}

/**
 * tool_2 select: (r9 garment + size, r10 landmarks, r11 mask, r12 pose, r13 parts) -> r14 source, r15 target.
 * All inputs are normalised [0,1]; outputs are in pixels of r9 and r3.
 */
export function tool2Select({ category, r9Size, r3Size, r10, r11, r12, r13 }) {
  const fit = FIT[category];
  if (!fit) throw new Error('unknown category ' + category);
  const [gw, gh] = r9Size, [pw, ph] = r3Size;
  const poly = r11.polygon.map((p) => px(p, gw, gh));
  const r14 = {
    polygon: poly,
    bbox: bboxOf(poly),
    anchorL: px(r10.left_anchor, gw, gh),
    anchorR: px(r10.right_anchor, gw, gh),
    hem: px(mid(r10.left_hem, r10.right_hem), gw, gh),
  };
  const k = completePose(r12, r13);
  let aL = k.left_shoulder, aR = k.right_shoulder;
  // the waistband sits above the hip joints, ~15% of the way up the torso
  if (category === 'bottom') { aL = lerp(k.left_hip, k.left_shoulder, 0.15); aR = lerp(k.right_hip, k.right_shoulder, 0.15); }
  // widen around the midpoint: body joints sit inside the garment's outer seams
  const m = mid(aL, aR);
  aL = lerp(m, aL, fit.widen); aR = lerp(m, aR, fit.widen);
  const partBoxes = fit.parts.map((p) => r13[p]).filter(Boolean).map((b) => [b[0] * pw, b[1] * ph, b[2] * pw, b[3] * ph]);
  const r15 = {
    anchorL: px(aL, pw, ph),
    anchorR: px(aR, pw, ph),
    hem: px(fit.hem(k), pw, ph),
    clip: partBoxes.length ? expand(unionBox(partBoxes), 0.12, pw, ph) : [0, 0, pw, ph],
  };
  return { r14, r15 };
}

/** Geometry of the garment warp: scale, rotation and placement (pure, unit-tested). */
export function warpParams(r14, r15) {
  const sMid = mid(r14.anchorL, r14.anchorR), tMid = mid(r15.anchorL, r15.anchorR);
  const sW = Math.hypot(r14.anchorR[0] - r14.anchorL[0], r14.anchorR[1] - r14.anchorL[1]);
  const tW = Math.hypot(r15.anchorR[0] - r15.anchorL[0], r15.anchorR[1] - r15.anchorL[1]);
  const sH = Math.hypot(r14.hem[0] - sMid[0], r14.hem[1] - sMid[1]);
  const tH = Math.hypot(r15.hem[0] - tMid[0], r15.hem[1] - tMid[1]);
  if (sW < 1 || sH < 1) throw new Error('garment landmarks are degenerate');
  const sx = tW / sW, sy = tH / sH;
  const angle = (Math.atan2(r15.anchorR[1] - r15.anchorL[1], r15.anchorR[0] - r15.anchorL[0])
    - Math.atan2(r14.anchorR[1] - r14.anchorL[1], r14.anchorR[0] - r14.anchorL[0])) * 180 / Math.PI;
  return { sx, sy, angle, sMid, tMid };
}

/** tool_3 compose: (r3 photo, r9 garment, r14, r15) -> r16 try-on PNG buffer. */
export async function tool3Compose({ r3Path, r9Path, r14, r15 }) {
  const r9meta = await sharp(r9Path).metadata();
  const r3meta = await sharp(r3Path).metadata();
  const [W, H] = [r3meta.width, r3meta.height];
  const { sx, sy, angle, sMid, tMid } = warpParams(r14, r15);

  // 1. cut the garment out with the r14 polygon
  const pts = r14.polygon.map((p) => p.join(',')).join(' ');
  const maskSvg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${r9meta.width}" height="${r9meta.height}"><polygon points="${pts}" fill="#fff"/></svg>`);
  const cut = await sharp(r9Path).ensureAlpha().composite([{ input: maskSvg, blend: 'dest-in' }]).png().toBuffer();
  let [bx0, by0, bx1, by1] = r14.bbox.map(Math.round);
  bx0 = Math.max(0, bx0); by0 = Math.max(0, by0); bx1 = Math.min(r9meta.width, bx1); by1 = Math.min(r9meta.height, by1);
  const cw = bx1 - bx0, ch = by1 - by0;
  if (cw < 2 || ch < 2) throw new Error('garment mask is empty');

  // 2. scale so anchors and hem land on the target, then rotate to the shoulder/hip line
  const rw = Math.max(1, Math.round(cw * sx)), rh = Math.max(1, Math.round(ch * sy));
  const scaled = await sharp(cut).extract({ left: bx0, top: by0, width: cw, height: ch }).resize(rw, rh, { fit: 'fill' }).png().toBuffer();
  const anchor = [(sMid[0] - bx0) * sx, (sMid[1] - by0) * sy];
  const rot = await sharp(scaled).rotate(angle, { background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer({ resolveWithObject: true });
  const th = angle * Math.PI / 180;
  const c = [rw / 2, rh / 2], c2 = [rot.info.width / 2, rot.info.height / 2];
  const d = [anchor[0] - c[0], anchor[1] - c[1]];
  const a2 = [d[0] * Math.cos(th) - d[1] * Math.sin(th) + c2[0], d[0] * Math.sin(th) + d[1] * Math.cos(th) + c2[1]];
  let left = Math.round(tMid[0] - a2[0]), top = Math.round(tMid[1] - a2[1]);

  // 3. crop the layer to the photo bounds (sharp cannot composite off-canvas)
  const ox0 = Math.max(0, -left), oy0 = Math.max(0, -top);
  const ox1 = Math.min(rot.info.width, W - left), oy1 = Math.min(rot.info.height, H - top);
  if (ox1 - ox0 < 1 || oy1 - oy0 < 1) throw new Error('garment lands outside the photo');
  const piece = await sharp(rot.data).extract({ left: ox0, top: oy0, width: ox1 - ox0, height: oy1 - oy0 }).png().toBuffer();
  left += ox0; top += oy0;

  // 4. clip to the body region from r15 and add a soft shadow, then composite over r3
  const [cx0, cy0, cx1, cy1] = r15.clip.map(Math.round);
  const clipSvg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect x="${cx0}" y="${cy0}" width="${cx1 - cx0}" height="${cy1 - cy0}" fill="#fff"/></svg>`);
  const blank = { create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } };
  const layer = await sharp(blank).composite([{ input: piece, left, top }, { input: clipSvg, blend: 'dest-in' }]).png().toBuffer();
  const shadow = await sharp(layer).ensureAlpha().linear([0, 0, 0, 0.35], [0, 0, 0, 0]).blur(6).png().toBuffer();
  return sharp(r3Path).ensureAlpha().composite([{ input: shadow, left: 3, top: 4 }, { input: layer }]).png().toBuffer();
}
