// Visual vocabularies used by r4/r10 (emphasis effects) and r11 (scene framings),
// and the canvas renderer shared by previews, the in-app player and the exported player (r12).

export const EFFECTS = [
  { id: 'highlight', name: 'Highlight box', hint: 'Coloured outline around the region' },
  { id: 'spotlight', name: 'Spotlight', hint: 'Dim everything except the region' },
  { id: 'pulse', name: 'Pulse', hint: 'Pulsing ring that draws the eye' },
  { id: 'underline', name: 'Underline', hint: 'Line drawn under the region' },
  { id: 'arrow', name: 'Arrow', hint: 'Arrow pointing at the region' },
  { id: 'tint', name: 'Tint', hint: 'Translucent colour wash over the region' },
  { id: 'none', name: 'None', hint: 'No emphasis' },
];
export const EFFECT_IDS = EFFECTS.map((e) => e.id);

export const FRAMINGS = [
  { id: 'full', name: 'Full figure', hint: 'Whole figure stays in view' },
  { id: 'focus', name: 'Focus', hint: 'Zoom so the region fills ~60% of the frame' },
  { id: 'closeup', name: 'Close-up', hint: 'Zoom so the region fills the frame' },
];
export const FRAMING_IDS = FRAMINGS.map((f) => f.id);

/**
 * Draw one frame. Self-contained (no closures) so it can be embedded in the exported player.
 * @param ctx CanvasRenderingContext2D
 * @param img HTMLImageElement (the figure, r1)
 * @param scene {box:{x,y,w,h}|null, framing, effect}  (normalized box)
 * @param prev  previous scene or null (for camera easing)
 * @param p     progress within the scene, 0..1
 * @param t     absolute seconds (for pulsing)
 */
export function drawScene(ctx, img, scene, prev, p, t) {
  const W = ctx.canvas.width, H = ctx.canvas.height;
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  const base = Math.min(W / iw, H / ih);
  function camFor(s) {
    const full = { cx: 0.5, cy: 0.5, z: 1 };
    if (!s || !s.box || s.framing === 'full' || !s.framing) return full;
    const b = s.box;
    const fill = s.framing === 'closeup' ? 0.9 : 0.6;
    const zw = (fill * W) / (b.w * iw * base), zh = (fill * H) / (b.h * ih * base);
    const z = Math.max(1, Math.min(zw, zh, 6));
    return { cx: b.x + b.w / 2, cy: b.y + b.h / 2, z };
  }
  const ease = (u) => (u < 0 ? 0 : u > 1 ? 1 : u * u * (3 - 2 * u));
  const a = camFor(prev), c = camFor(scene);
  const k = ease(p / 0.25);
  const cam = { cx: a.cx + (c.cx - a.cx) * k, cy: a.cy + (c.cy - a.cy) * k, z: a.z + (c.z - a.z) * k };
  const s = base * cam.z;
  let ox = W / 2 - cam.cx * iw * s, oy = H / 2 - cam.cy * ih * s;
  // clamp so we don't show beyond the image when zoomed
  if (iw * s >= W) ox = Math.min(0, Math.max(W - iw * s, ox)); else ox = (W - iw * s) / 2;
  if (ih * s >= H) oy = Math.min(0, Math.max(H - ih * s, oy)); else oy = (H - ih * s) / 2;
  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);
  ctx.drawImage(img, ox, oy, iw * s, ih * s);
  if (scene && scene.box && scene.effect && scene.effect !== 'none') {
    const b = scene.box;
    const x = ox + b.x * iw * s, y = oy + b.y * ih * s, w = b.w * iw * s, h = b.h * ih * s;
    const fade = ease((p - 0.15) / 0.2);
    const col = '#e8590c';
    ctx.globalAlpha = fade;
    ctx.lineWidth = Math.max(2, Math.min(W, H) / 160);
    ctx.strokeStyle = col;
    switch (scene.effect) {
      case 'highlight':
        ctx.strokeRect(x - 4, y - 4, w + 8, h + 8);
        break;
      case 'spotlight':
        ctx.fillStyle = 'rgba(0,0,0,0.55)';
        ctx.beginPath();
        ctx.rect(0, 0, W, H);
        ctx.rect(x + w + 6, y - 6, -(w + 12), h + 12);
        ctx.fill('evenodd');
        break;
      case 'pulse': {
        const r = Math.hypot(w, h) / 2 + 6 + 6 * Math.sin(t * 6);
        ctx.beginPath();
        ctx.ellipse(x + w / 2, y + h / 2, r * (w / Math.hypot(w, h)) + 8, r * (h / Math.hypot(w, h)) + 8, 0, 0, Math.PI * 2);
        ctx.stroke();
        break;
      }
      case 'underline': {
        const u = ease((p - 0.15) / 0.35);
        ctx.lineWidth *= 1.6;
        ctx.beginPath();
        ctx.moveTo(x, y + h + 6);
        ctx.lineTo(x + w * u, y + h + 6);
        ctx.stroke();
        break;
      }
      case 'arrow': {
        const tx = x + w / 2, ty = y - 6;
        const len = Math.max(30, Math.min(W, H) / 8);
        const sx = tx - len * 0.6, sy = Math.max(8, ty - len);
        ctx.lineWidth *= 1.4;
        ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(tx, ty); ctx.stroke();
        const ang = Math.atan2(ty - sy, tx - sx), hl = 12;
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(tx - hl * Math.cos(ang - 0.45), ty - hl * Math.sin(ang - 0.45));
        ctx.lineTo(tx - hl * Math.cos(ang + 0.45), ty - hl * Math.sin(ang + 0.45));
        ctx.closePath(); ctx.fillStyle = col; ctx.fill();
        break;
      }
      case 'tint':
        ctx.fillStyle = 'rgba(232,89,12,0.28)';
        ctx.fillRect(x, y, w, h);
        break;
    }
  }
  ctx.restore();
}
