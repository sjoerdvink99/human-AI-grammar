// End-to-end smoke test of every model operation through the running server (real Claude CLI calls).
// Usage: npx tsx scripts/smoke.ts <found_object.json>   (server must be running on :8787)
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tool1SelectDiverse } from '../src/tools/tool1';
import { fitObjectBox } from '../src/tools/tool2';
import type { Association, Layout } from '../src/types';

const base = process.env.API ?? 'http://localhost:8787';
async function op<T>(name: string, body: unknown): Promise<T> {
  const t = Date.now();
  const r = await fetch(`${base}/api/op/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(`${name}: ${j.error}`);
  console.log(`✓ ${name} (${((Date.now() - t) / 1000).toFixed(1)}s)`);
  return j.result;
}
const blankPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';

const foundObject = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const settings = { basis: 'any' as const, theme: '', count: 4 };
const cands = await op<Association[]>('associationCandidates', { foundObject, settings });
const assocs = await op<Association[]>('selectAssociations', { foundObject, settings, candidates: cands, count: 4 });
console.log('  associations:', assocs.map((a) => `${a.concept} [${a.basis}] ${a.score}`).join(' | '));
const association = assocs[0];
const variantSettings = { direction: 'funnier' as const, note: '', count: 3 };
const vraw = await op<Association[]>('associationVariants', { foundObject, association, associationSettings: settings, variantSettings });
const vsel = await op<Association[]>('selectAssociations', { foundObject, settings: variantSettings, candidates: vraw, count: 3 });
console.log('  variants:', vsel.map((a) => a.concept).join(' | '));
const visualSettings = { tone: 'playful' as const, scene: '', complexity: 'moderate' as const, perspective: 'any' as const };
const descs = await op<string[]>('descriptionCandidates', { foundObject, association, visualSettings });
const emb = await op<number[][]>('embed', { texts: descs });
const visual = tool1SelectDiverse(descs, emb, 4);
const elements = await op<string[][]>('extractElements', { visualDescriptions: visual });
const sugg = await op<string[]>('expandElements', { foundObject, association, visualSettings, visualDescriptions: visual, elements: elements.flat() });
console.log('  description:', visual[0], '\n  elements:', elements[0], '\n  suggested:', sugg);
const chosen = [...elements[0].slice(0, 3), sugg[0]];
const refined = await op<{ elements: string[] }>('modifyElements', { description: visual[0], chosenElements: [...chosen, 'something nice'], visualSettings });
console.log('  refined:', refined.elements);
const objectBox = { id: 'object', label: foundObject.label, isObject: true, ...fitObjectBox(foundObject.width, foundObject.height, 512) };
const layout = await op<Layout>('layout', { foundObject, description: visual[0], chosenElements: chosen, objectBox });
console.log('  layout:', layout.map((b) => `${b.label}@${Math.round(b.x)},${Math.round(b.y)}`).join(' '));
const style = { medium: 'flat vector illustration', palette: 'warm', lineWeight: 'medium', notes: '' };
const prompt = await op<string>('composePrompt', { foundObject, description: visual[0], chosenElements: chosen, layout, sketchPng: blankPng, style });
console.log('  prompt:', prompt);
mkdirSync('.tmp', { recursive: true });
const svg = await op<string>('generateImage', { foundObject, layout, sketchPng: blankPng, imagePrompt: prompt, variant: 0, of: 4 });
writeFileSync('.tmp/ref.svg', svg);
const pencil = await op<string>('pencil', { referenceSvg: svg });
writeFileSync('.tmp/pencil.svg', pencil);
console.log('done; wrote .tmp/ref.svg and .tmp/pencil.svg');
