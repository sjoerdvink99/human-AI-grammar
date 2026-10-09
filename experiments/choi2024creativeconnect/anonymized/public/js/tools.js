// Deterministic tool steps of the design (shared by the browser and node tests).
// All boxes are normalized to the canvas: {x, y, w, h} in [0, 1].

export const clamp01 = (v) => Math.min(1, Math.max(0, Number(v) || 0));

export function normBox(b) {
  const x = clamp01(b.x), y = clamp01(b.y);
  const w = Math.max(0.02, Math.min(1 - x, clamp01(b.w)));
  const h = Math.max(0.02, Math.min(1 - y, clamp01(b.h)));
  return { x, y, w, h };
}

const area = (b) => b.w * b.h;
let idCounter = 0;
export const uid = (p = 'id') => `${p}${Date.now().toString(36)}${(idCounter++).toString(36)}`;

/**
 * tool_2 extract: r5* (per-keyword groundings) -> r6 (reference layout).
 * Deduplicates keywords case-insensitively and keeps the largest box for each.
 */
export function tool2ExtractLayout(groundings) {
  const byKey = new Map();
  for (const g of groundings || []) {
    const keyword = String(g.keyword || '').trim();
    if (!keyword) continue;
    for (const raw of g.boxes || []) {
      const box = normBox(raw);
      const k = keyword.toLowerCase();
      const prev = byKey.get(k);
      if (!prev || area(box) > area(prev.box)) byKey.set(k, { keyword, box });
    }
  }
  return { items: [...byKey.values()] };
}

/** Find a free spot for a new box, scanning a coarse grid for least overlap. */
function freeSlot(items, size = 0.22) {
  let best = null;
  for (let gy = 0; gy <= 3; gy++) {
    for (let gx = 0; gx <= 3; gx++) {
      const b = { x: 0.04 + gx * 0.24, y: 0.04 + gy * 0.24, w: size, h: size };
      const overlap = items.reduce((s, it) => s + intersect(b, it.box), 0);
      if (!best || overlap < best.overlap) best = { box: normBox(b), overlap };
      if (overlap === 0) return best.box;
    }
  }
  return best.box;
}

export function intersect(a, b) {
  const w = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const h = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return w * h;
}

/**
 * tool_4 compose: selected keywords r7* (+ reference layout r6, + current layout r8)
 * -> composition layout r8. Keeps the user's placement of keywords that stay selected,
 * removes deselected ones, places new ones at their reference position or a free slot.
 */
export function tool4Compose({ selected, referenceLayout, layout }) {
  const sel = (selected || []).map((s) => String(s).trim()).filter(Boolean);
  const selLower = new Set(sel.map((s) => s.toLowerCase()));
  const items = (layout?.items || []).filter((it) => selLower.has(it.keyword.toLowerCase()));
  const present = new Set(items.map((it) => it.keyword.toLowerCase()));
  const ref = new Map((referenceLayout?.items || []).map((it) => [it.keyword.toLowerCase(), it.box]));
  for (const kw of sel) {
    const k = kw.toLowerCase();
    if (present.has(k)) continue;
    const box = ref.get(k) ? { ...ref.get(k) } : freeSlot(items);
    items.push({ id: uid('b'), keyword: kw, box });
    present.add(k);
  }
  return { version: (layout?.version || 0) + 1, items };
}

const ARRANGEMENTS = ['row', 'column', 'grid', 'focal', 'diagonal', 'stacked'];

/**
 * tool_3 expand: region r12 -> candidate slot layouts r15* inside the region.
 * k = number of slots per candidate.
 */
export function tool3ExpandRegion(region, k) {
  const r = normBox(region || { x: 0, y: 0, w: 1, h: 1 });
  const n = Math.max(1, Math.min(6, k | 0));
  const inR = (fx, fy, fw, fh) => normBox({ x: r.x + fx * r.w, y: r.y + fy * r.h, w: fw * r.w, h: fh * r.h });
  const pad = 0.04;
  return ARRANGEMENTS.map((name) => {
    const slots = [];
    for (let i = 0; i < n; i++) {
      if (name === 'row') { const w = (1 - pad * (n + 1)) / n; slots.push(inR(pad + i * (w + pad), 0.2, w, 0.6)); }
      else if (name === 'column') { const h = (1 - pad * (n + 1)) / n; slots.push(inR(0.2, pad + i * (h + pad), 0.6, h)); }
      else if (name === 'grid') {
        const cols = Math.ceil(Math.sqrt(n)), rows = Math.ceil(n / cols);
        const w = (1 - pad * (cols + 1)) / cols, h = (1 - pad * (rows + 1)) / rows;
        slots.push(inR(pad + (i % cols) * (w + pad), pad + Math.floor(i / cols) * (h + pad), w, h));
      } else if (name === 'focal') {
        if (i === 0) slots.push(inR(0.15, 0.1, 0.7, 0.62));
        else { const w = (1 - pad * n) / Math.max(1, n - 1); slots.push(inR(pad + (i - 1) * (w + pad), 0.76, w, 0.2)); }
      } else if (name === 'diagonal') {
        const s = Math.min(0.6, 1.4 / n), step = n > 1 ? (1 - s) / (n - 1) : 0;
        slots.push(inR(i * step, i * step, s, s));
      } else if (name === 'stacked') {
        const s = 0.55, step = n > 1 ? 0.35 / (n - 1) : 0;
        slots.push(inR(0.1 + i * step, 0.35 - i * step * 0.8 + 0.1, s, s));
      }
    }
    return { id: name, name, slots };
  });
}

/** tool_3 select: candidate layouts r15* + chosen idea -> alternative layouts r22* (not the one already used). */
export function tool3SelectLayouts(candidates, usedId, n = 3) {
  return (candidates || []).filter((c) => c.id !== usedId).slice(0, n);
}
