// End-to-end smoke test of all model operations against the running API (npm run dev or npm start).
import { writeFileSync } from 'node:fs';
import { SAMPLE_DOC, SAMPLE_GOAL } from '../src/sample.ts';
const base = process.env.API ?? 'http://localhost:8787';
const post = async (p: string, b: unknown) => {
  const t = Date.now();
  const r = await fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
  const j = await r.json();
  console.log(p, r.status, `${((Date.now() - t) / 1000).toFixed(1)}s`);
  if (!r.ok) throw new Error(j.error);
  return j;
};
const { pieces, links } = await post('/api/story/pieces', { sourceText: SAMPLE_DOC, storyGoal: SAMPLE_GOAL });
const { units } = await post('/api/story/units', { sourceText: SAMPLE_DOC, storyGoal: SAMPLE_GOAL, pieces, links });
const { highlights } = await post('/api/encodings/highlights', { units });
const { iconKeywords } = await post('/api/encodings/icon-keywords', { units, highlights, pieceIds: pieces.map((p: { id: string }) => p.id) });
const { charts } = await post('/api/encodings/charts', { units, highlights });
const { style } = await post('/api/style', { pieces, units, iconKeywords });
const { style: style2 } = await post('/api/style/refresh', { style, pieces, previous: [style.palette] });
const { icons } = await post('/api/icons', { style, iconKeywords });
const out = { sourceText: SAMPLE_DOC, sourceName: 'sample', storyGoal: SAMPLE_GOAL, storyPieces: pieces, storyLinks: links, storyUnits: units, extractedStory: { pieces, units }, storyConfirmed: true, highlights, iconKeywords, charts, style, paletteHistory: [style2.palette], icons };
writeFileSync('scripts/smoke-output.json', JSON.stringify(out, null, 2));
console.log(JSON.stringify({ pieces, links, units: units.length, highlights: highlights.length, iconKeywords, charts: charts.map((c: { type: string; unitId: string }) => `${c.unitId}:${c.type}`), style, refreshed: style2.palette, icons: icons.map((i: { svg: string }) => i.svg.length) }, null, 1));
