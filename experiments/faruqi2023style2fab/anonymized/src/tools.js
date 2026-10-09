// Deterministic tool steps of System X (tool_1, tool_2, tool_3).
import { KIND_SYNONYMS, ZONE_TYPES, UNASSIGNED, LABEL_SET } from './zoneTypes.js';

/**
 * @typedef {{id:string,kind:string,x:number,y:number,w:number,h:number}} LayoutObject
 * @typedef {{width:number,height:number,unit:'m',objects:LayoutObject[]}} Layout
 * @typedef {{id:string,objectIds:string[],bbox:{x:number,y:number,w:number,h:number},area:number}} Zone
 * @typedef {{zoneId:string,ranked:{typeId:string,score:number}[]}} Match
 */

const UNIT_TO_M = { m: 1, cm: 0.01, mm: 0.001, ft: 0.3048, in: 0.0254 };
export const GRID = 0.05; // metres

const round = (v, step = GRID) => Math.round(v / step) * step;
const r2 = (v) => Math.round(v * 100) / 100;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function canonicalKind(kind) {
  const k = String(kind ?? '').trim().toLowerCase();
  if (KIND_SYNONYMS[k]) return KIND_SYNONYMS[k];
  const underscored = k.replace(/[\s-]+/g, '_');
  return KIND_SYNONYMS[underscored.replace(/_/g, ' ')] ?? (underscored || 'object');
}

/** tool_1 modify: r1_1 (raw layout) -> r1_2 (normalised layout in metres, snapped, clamped). */
export function normalizeLayout(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('Layout must be an object');
  const f = UNIT_TO_M[raw.unit ?? 'm'];
  if (!f) throw new Error(`Unknown unit "${raw.unit}"`);
  const width = Number(raw.width) * f;
  const height = Number(raw.height) * f;
  if (!(width > 0 && height > 0)) throw new Error('Layout needs positive width and height');
  const objs = Array.isArray(raw.objects) ? raw.objects : [];
  const used = new Set();
  const objects = [];
  objs.forEach((o, i) => {
    let w = Number(o.w) * f, h = Number(o.h) * f, x = Number(o.x) * f, y = Number(o.y) * f;
    if (![w, h, x, y].every(Number.isFinite) || w <= 0 || h <= 0) return; // drop invalid
    w = Math.max(GRID, round(Math.min(w, width)));
    h = Math.max(GRID, round(Math.min(h, height)));
    x = round(clamp(x, 0, width - w));
    y = round(clamp(y, 0, height - h));
    let id = String(o.id ?? `o${i + 1}`).trim() || `o${i + 1}`;
    while (used.has(id)) id = `${id}_`;
    used.add(id);
    objects.push({ id, kind: canonicalKind(o.kind), x: r2(x), y: r2(y), w: r2(w), h: r2(h) });
  });
  return { width: r2(round(width)), height: r2(round(height)), unit: 'm', objects };
}

/** Edge-to-edge distance between two axis-aligned rectangles. */
export function rectGap(a, b) {
  const dx = Math.max(0, Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w));
  const dy = Math.max(0, Math.max(a.y, b.y) - Math.min(a.y + a.h, b.y + b.h));
  return Math.hypot(dx, dy);
}

/** tool_2 extract: r1_2 -> r3_1, the grouping distance (m) derived from nearest-neighbour gaps. */
export function extractThreshold(layout) {
  const objs = layout.objects;
  if (objs.length < 2) return 0.5;
  const nn = objs.map((a) => Math.min(...objs.filter((b) => b !== a).map((b) => rectGap(a, b))));
  nn.sort((p, q) => p - q);
  const p75 = nn[Math.min(nn.length - 1, Math.floor(nn.length * 0.75))];
  return r2(clamp(round(p75 * 1.5 + 0.2), 0.2, 3));
}

/** tool_2 decompose: r1_2 + r3 -> r4 (zones = single-linkage groups of objects within threshold). */
export function decomposeZones(layout, threshold) {
  const t = Number(threshold);
  if (!Number.isFinite(t) || t < 0) throw new Error('Threshold must be a non-negative number');
  const objs = layout.objects;
  const parent = objs.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < objs.length; i++)
    for (let j = i + 1; j < objs.length; j++)
      if (rectGap(objs[i], objs[j]) <= t + 1e-9) parent[find(i)] = find(j);
  const groups = new Map();
  objs.forEach((o, i) => {
    const r = find(i);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(o);
  });
  const zones = [...groups.values()].map((members) => {
    const x0 = Math.min(...members.map((o) => o.x)), y0 = Math.min(...members.map((o) => o.y));
    const x1 = Math.max(...members.map((o) => o.x + o.w)), y1 = Math.max(...members.map((o) => o.y + o.h));
    const bbox = { x: r2(x0), y: r2(y0), w: r2(x1 - x0), h: r2(y1 - y0) };
    return { objectIds: members.map((o) => o.id), bbox, area: r2(bbox.w * bbox.h) };
  });
  zones.sort((a, b) => a.bbox.y - b.bbox.y || a.bbox.x - b.bbox.x);
  return zones.map((z, i) => ({ id: `z${i + 1}`, ...z }));
}

/** Score how well one zone fits one zone type (0..1). */
export function zoneTypeScore(zone, kinds, type) {
  if (!kinds.length) return 0;
  const typeKinds = new Set(type.kinds);
  const covered = kinds.filter((k) => typeKinds.has(k)).length / kinds.length;
  if (covered === 0) return 0;
  const distinct = new Set(kinds.filter((k) => typeKinds.has(k))).size;
  const breadth = Math.min(1, distinct / Math.min(2, type.kinds.length));
  const [lo, hi] = type.area;
  const areaFit = zone.area >= lo && zone.area <= hi ? 1 : Math.exp(-Math.abs(Math.log(zone.area < lo ? zone.area / lo : zone.area / hi)));
  return r2(0.6 * covered + 0.25 * breadth + 0.15 * areaFit);
}

/** tool_2 match: r4 + r2 -> r5 (per-zone ranked match records). */
export function matchZones(layout, zones, zoneTypes = ZONE_TYPES) {
  const byId = new Map(layout.objects.map((o) => [o.id, o]));
  return zones.map((z) => {
    const kinds = z.objectIds.map((id) => byId.get(id)?.kind).filter(Boolean);
    const ranked = zoneTypes
      .map((t) => ({ typeId: t.id, score: zoneTypeScore(z, kinds, t) }))
      .sort((a, b) => b.score - a.score);
    return { zoneId: z.id, ranked };
  });
}

export const ASSIGN_MIN_SCORE = 0.4;

/** tool_2 assign: r5 -> r6 / r9 (one categorical label per zone). */
export function assignLabels(matches, minScore = ASSIGN_MIN_SCORE) {
  const labels = {};
  for (const m of matches) {
    const best = m.ranked[0];
    labels[m.zoneId] = best && best.score >= minScore ? best.typeId : UNASSIGNED;
  }
  return labels;
}

export function validateLabels(labels, zones) {
  const out = {};
  for (const z of zones) {
    const l = labels?.[z.id];
    out[z.id] = LABEL_SET.includes(l) ? l : UNASSIGNED;
  }
  return out;
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** tool_3 translate: r1_3 (spatial) -> r8 (visual, SVG image). */
export function renderLayoutSvg(layout, { pxPerM = 60, title = '' } = {}) {
  const pad = 30;
  const W = layout.width * pxPerM + pad * 2, H = layout.height * pxPerM + pad * 2 + (title ? 24 : 0);
  const oy = title ? 24 : 0;
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Helvetica, Arial, sans-serif">`,
    `<rect width="100%" height="100%" fill="#ffffff"/>`,
  ];
  if (title) parts.push(`<text x="${pad}" y="20" font-size="14" fill="#222">${esc(title)}</text>`);
  // grid every metre
  for (let gx = 0; gx <= layout.width; gx += 1)
    parts.push(`<line x1="${pad + gx * pxPerM}" y1="${oy + pad}" x2="${pad + gx * pxPerM}" y2="${oy + pad + layout.height * pxPerM}" stroke="#eee"/>`);
  for (let gy = 0; gy <= layout.height; gy += 1)
    parts.push(`<line x1="${pad}" y1="${oy + pad + gy * pxPerM}" x2="${pad + layout.width * pxPerM}" y2="${oy + pad + gy * pxPerM}" stroke="#eee"/>`);
  parts.push(`<rect x="${pad}" y="${oy + pad}" width="${layout.width * pxPerM}" height="${layout.height * pxPerM}" fill="none" stroke="#333" stroke-width="4"/>`);
  for (const o of layout.objects) {
    const x = pad + o.x * pxPerM, y = oy + pad + o.y * pxPerM, w = o.w * pxPerM, h = o.h * pxPerM;
    parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="3" fill="#dfe7f2" stroke="#4a5a70" stroke-width="1.5"/>`);
    const fs = Math.max(8, Math.min(12, w / Math.max(4, o.kind.length) * 1.6));
    parts.push(`<text x="${x + w / 2}" y="${y + h / 2}" font-size="${fs.toFixed(1)}" text-anchor="middle" dominant-baseline="middle" fill="#223">${esc(o.kind.replace(/_/g, ' '))}</text>`);
  }
  parts.push(`<text x="${W - pad}" y="${H - 8}" font-size="10" text-anchor="end" fill="#888">${layout.width} m × ${layout.height} m</text>`);
  parts.push('</svg>');
  return parts.join('\n');
}
