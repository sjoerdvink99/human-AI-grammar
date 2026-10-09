// Smoke test: calls every model operation once against the running server.
import { mkdirSync, writeFileSync } from 'node:fs';
import { composeOverlay } from '../src/tools/overlay.ts';
import { translateLayout, translateRegions } from '../src/tools/regions.ts';
import type { ModelRequest, Visual } from '../shared/types.ts';
// Usage: npm start (in another shell), then: npx tsx scripts/smoke.ts
mkdirSync('data/smoke', { recursive: true });
const call = async (request: ModelRequest) => {
  const res = await fetch('http://localhost:8787/api/model', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ request, variant: 0 }) });
  return { status: res.status, ...(await res.json()) } as { status: number; visual?: Visual; error?: string };
};
const [b1, b2] = await Promise.all([call({ op: 'generateFromPrompt', prompt: 'a lighthouse on a cliff at dusk' }), call({ op: 'generateFromPrompt', prompt: 'a red hot-air balloon' })]);
if (!b1.visual || !b2.visual) throw new Error(`generateFromPrompt failed: ${b1.error ?? b2.error}`);
console.log('generateFromPrompt: ok');
const base = b1.visual;
const other = b2.visual;
const sketch: Visual = { id: 's', kind: 'svg', svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="#fff"/><path d="M60 400 L250 120 L450 400 Z" fill="none" stroke="#111" stroke-width="6"/><circle cx="400" cy="100" r="40" fill="none" stroke="#e4572e" stroke-width="6"/></svg>' };
const reqs: ModelRequest[] = [
  { op: 'generateFromSketch', prompt: 'a snowy mountain with a sun', reference: sketch },
  { op: 'modifyRegions', working: base, prompt: 'a lighthouse on a cliff at dusk', regions: translateRegions(['add a large full moon', 'turn the sea into a frozen ice field'], [{ x: 20, y: 20, w: 150, h: 150 }, { x: 0, y: 300, w: 220, h: 212 }]) },
  { op: 'modifyFromNode', image: base, prompt: 'a lighthouse on a cliff during a thunderstorm' },
  { op: 'generateBranch', instruction: 'the same place seen from underwater', lineage: ['a lighthouse on a cliff at dusk'] },
  { op: 'modifyWithReference', working: base, prompt: 'a lighthouse on a cliff at dusk', reference: other },
  { op: 'composeScene', description: 'a lighthouse with a balloon floating above', elements: [base, other], layout: translateLayout([{ elementId: base.id, box: { x: 0, y: 0, w: 512, h: 512 }, note: 'background' }, { elementId: other.id, box: { x: 300, y: 30, w: 150, h: 150 }, note: 'balloon' }]) },
  { op: 'blendRegion', composite: composeOverlay(base, other, { x: 300, y: 300, w: 180, h: 180 }), region: translateRegions(['blend the small picture in as a painting hanging on the house'], [{ x: 280, y: 280, w: 220, h: 220 }])[0] },
];
const results = await Promise.all(reqs.map(async (r) => {
  const t = Date.now();
  const j = await call(r);
  if (j.visual?.kind === 'svg') writeFileSync(`data/smoke/${r.op}.svg`, j.visual.svg);
  return `${r.op}: ${j.status} ${j.error ?? 'ok'} ${Date.now() - t}ms`;
}));
console.log(results.join('\n'));
