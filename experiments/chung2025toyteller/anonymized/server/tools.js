// Deterministic [tool ...] steps of the design.
import { FEATURE_KEYS, FEATURE_SPEC, boundsOf } from './schemas.js';
import { PRECEDENTS } from './precedents.js';
import { planToSvg } from '../public/shared/plan-svg.js';

/** [tool compose] (r3? + r6 + r7) → r8 / r17 / r18 plan. Without a footprint the rooms' envelope is used. */
export function composePlan({ footprint, rooms, items }, { id, source } = {}) {
  let fp = footprint;
  let envelope = false;
  if (!fp || fp.length < 3) {
    const b = boundsOf(rooms.flatMap((r) => [{ x: r.x, y: r.y }, { x: r.x + r.w, y: r.y + r.h }]));
    fp = [{ x: b.minX, y: b.minY }, { x: b.maxX, y: b.minY }, { x: b.maxX, y: b.maxY }, { x: b.minX, y: b.maxY }];
    envelope = true;
  }
  return { id, source, footprint: fp, envelope, rooms, items: items || [], createdAt: new Date().toISOString() };
}

/** [tool translate] r5 label categorical → r9 instruction numeric (target metrics per typology). */
export const TYPOLOGY_TARGETS = {
  linear: { circulationPct: 18, publicPrivateRatio: 0.8, daylightPct: 70, maxDepthM: 7 },
  'L-shaped': { circulationPct: 15, publicPrivateRatio: 1.0, daylightPct: 65, maxDepthM: 9 },
  courtyard: { circulationPct: 20, publicPrivateRatio: 1.0, daylightPct: 85, maxDepthM: 8 },
  compact: { circulationPct: 10, publicPrivateRatio: 1.0, daylightPct: 50, maxDepthM: 12 },
  'open-plan': { circulationPct: 5, publicPrivateRatio: 2.5, daylightPct: 75, maxDepthM: 14 },
  'split-wing': { circulationPct: 16, publicPrivateRatio: 0.7, daylightPct: 70, maxDepthM: 8 },
};
export function translateTypology(typology) {
  const t = TYPOLOGY_TARGETS[typology];
  if (!t) throw new Error(`unknown typology ${typology}`);
  return { ...t };
}

/** Measured plan metrics, used alongside r9 in the description prompt. */
export function measurePlan(plan) {
  const area = plan.rooms.reduce((s, r) => s + r.w * r.h, 0);
  const pub = plan.rooms.filter((r) => ['living', 'kitchen', 'dining', 'terrace'].includes(r.type)).reduce((s, r) => s + r.w * r.h, 0);
  const priv = plan.rooms.filter((r) => ['bedroom', 'bathroom', 'study'].includes(r.type)).reduce((s, r) => s + r.w * r.h, 0);
  const circ = plan.rooms.filter((r) => r.type === 'hall').reduce((s, r) => s + r.w * r.h, 0);
  return {
    roomAreaM2: +area.toFixed(1),
    circulationPct: area ? +((100 * circ) / area).toFixed(1) : 0,
    publicPrivateRatio: priv ? +(pub / priv).toFixed(2) : null,
  };
}

/** [tool compose] r8 + r5 + r9 (+ r1) → r10 instruction multimodal (plan drawing + structured text). */
export function composeDescribePrompt({ plan, typology, targets, brief }) {
  const planSvg = planToSvg(plan, { scale: 20 });
  const text = [
    'Write a clear, engaging 2–3 paragraph description of this floor plan for the client, followed by a short bullet list',
    'titled "How it meets the targets" that compares the measured metrics with the target metrics. Plain text, no markdown headings.',
    brief ? `\nDesign brief (JSON): ${JSON.stringify(brief)}` : '',
    `\nLayout typology: ${typology}`,
    `Target metrics for this typology: ${JSON.stringify(targets)}`,
    `Measured metrics: ${JSON.stringify(measurePlan(plan))}`,
    `\nRooms (metres, origin top-left): ${JSON.stringify(plan.rooms.map(({ name, type, x, y, w, h }) => ({ name, type, x, y, w, h })))}`,
    `Furniture and openings: ${JSON.stringify(plan.items.map(({ kind, room, x, y }) => ({ kind, room, x, y })))}`,
  ].join('\n');
  return { text, planSvg };
}

/** [tool compose] r1 + r12 → r13 instruction language. */
export function composeProgramPrompt({ brief, idea }) {
  return [
    'You are an architect writing a spatial program for a house.',
    'From the design brief and the client\'s idea below, write a narrative spatial program of 150–250 words:',
    'which rooms exist, their approximate sizes, how they relate (adjacency, views, privacy, flow) and the overall shape of the house.',
    'Plain prose, no headings or lists.',
    `\nDesign brief (JSON): ${JSON.stringify(brief)}`,
    `\nClient idea: ${idea}`,
  ].join('\n');
}

/** [tool match] r15 numeric → r16 selection numeric* : nearest precedents in normalised feature space. */
export function matchPrecedents(features, k = 3, library = PRECEDENTS) {
  const norm = (f) => FEATURE_KEYS.map((key) => (f[key] - FEATURE_SPEC[key].min) / (FEATURE_SPEC[key].max - FEATURE_SPEC[key].min));
  const q = norm(features);
  return library
    .map((p) => {
      const v = norm(p.features);
      const distance = Math.sqrt(v.reduce((s, x, i) => s + (x - q[i]) ** 2, 0));
      return { name: p.name, typology: p.typology, features: p.features, distance: +distance.toFixed(3) };
    })
    .sort((a, b) => a.distance - b.distance)
    .slice(0, k);
}

/** [tool compose] r16* → r4_2 : inverse-distance weighted blend of the matched feature vectors. */
export function composeFeatures(matches) {
  if (!matches.length) throw new Error('no matches to compose');
  const w = matches.map((m) => 1 / (m.distance + 0.05));
  const total = w.reduce((a, b) => a + b, 0);
  const out = {};
  for (const key of FEATURE_KEYS) {
    const v = matches.reduce((s, m, i) => s + m.features[key] * w[i], 0) / total;
    out[key] = FEATURE_SPEC[key].int ? Math.round(v) : +v.toFixed(2);
  }
  return out;
}

/** [tool execute] r8 + r11 → r20 artifact multimodal : a self-contained HTML report. */
export function buildReport({ plan, description, title = 'Floor plan' }) {
  const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  const m = measurePlan(plan);
  const rows = plan.rooms.map((r) => `<tr><td>${esc(r.name)}</td><td>${esc(r.type)}</td><td>${(r.w * r.h).toFixed(1)}</td></tr>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>body{font-family:Georgia,serif;max-width:900px;margin:40px auto;color:#222;line-height:1.5}svg{max-width:100%;height:auto;border:1px solid #ddd}table{border-collapse:collapse}td,th{border-bottom:1px solid #ddd;padding:4px 12px;text-align:left}.desc{white-space:pre-wrap}</style>
</head><body><h1>${esc(title)}</h1>
<figure>${planToSvg(plan, { scale: 30 })}<figcaption>Plan ${esc(plan.id || '')} — ${m.roomAreaM2} m² of rooms</figcaption></figure>
<h2>Description</h2><div class="desc">${esc(description)}</div>
<h2>Schedule of rooms</h2><table><tr><th>Room</th><th>Type</th><th>m²</th></tr>${rows}</table>
<p><small>Generated ${new Date().toISOString()}</small></p></body></html>`;
}
