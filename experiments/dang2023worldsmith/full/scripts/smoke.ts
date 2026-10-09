// End-to-end smoke test: exercises every model operation through the running server,
// applying the same client-side tool steps (buildRequest + post) as the UI.
import fs from 'node:fs';
import { XMLValidator } from 'fast-xml-parser';
import { buildRequest } from '../src/requests';
import { blendMask, composeWorldSvg } from '../src/tools';
import type { Asset, GenInputs, ModelResponse } from '../src/types';

const BASE = process.env.BASE || 'http://localhost:8787';
const out = process.argv[2] || '/tmp/sx';
fs.mkdirSync(out, { recursive: true });

async function call(op: object): Promise<ModelResponse> {
  const r = await fetch(BASE + '/api/model', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...op, variation: 0, of: 1 }) });
  const d = await r.json();
  if (!r.ok) throw new Error(d.error);
  return d;
}
async function run(name: string, inputs: GenInputs, assets: Asset[] = []) {
  const t = Date.now();
  const { op, post } = buildRequest(inputs, assets);
  const res = await call(op);
  const svg = post ? post(res) : res.svg;
  const ok = XMLValidator.validate(svg) === true;
  fs.writeFileSync(`${out}/${name}.svg`, svg);
  console.log(`${name}: ${ok ? 'valid' : 'INVALID'} ${svg.length} chars ${((Date.now() - t) / 1000).toFixed(0)}s`);
  return svg;
}
const line = (pts: [number, number][], width: number, color = '#333') => ({ points: pts.map(([x, y]) => ({ x, y })), width, color });

const scene = 'a misty fishing village on stilts at the edge of a lagoon';
const tile = await run('p1_text', { kind: 'text', prompt: scene });
const [sk, refine, regions, branch, asset] = await Promise.all([
  run('p2_sketch', { kind: 'sketch', prompt: 'a volcano island with a river', sketch: [line([[50, 400], [256, 100], [460, 400]], 8, '#7a4b2a'), line([[256, 380], [300, 512]], 10, '#1e88e5')] }),
  run('p3_refine', { kind: 'sketch-refine', prompt: scene, baseImage: tile, sketch: [line([[380, 80], [420, 60], [460, 80]], 4, '#222')] }),
  run('p4_regions', { kind: 'regions', prompt: scene, baseImage: tile, regions: [{ id: 'r', description: 'a red sailboat', color: '#f00', strokes: [line([[100, 380], [200, 380], [200, 450], [100, 450]], 50)] }] }),
  run('p6_branch', { kind: 'branch', prompt: scene + ' at night under lanterns', previousPrompt: scene, baseImage: tile }),
  run('p7_asset', { kind: 'asset', prompt: 'a crooked wizard tower with a glowing window' }),
]);
void sk; void refine; void regions; void branch;
const assets: Asset[] = [{ id: 'a1', name: 'tower', prompt: '', svg: asset, tileId: '', nodeId: '' }];
const blended = await run('p8_blend', {
  kind: 'asset-blend', prompt: 'the tower stands on the shore, its base in reeds', scenePrompt: scene, baseImage: tile,
  placement: { assetId: 'a1', x: 300, y: 200, w: 180, h: 180 }, border: [line([[300, 370], [480, 370]], 40)],
}, assets);
const layout = { a: { x: 80, y: 120, w: 500, h: 500 }, b: { x: 900, y: 250, w: 520, h: 520 } };
const t0 = Date.now();
const res = await call({ op: 'compose-world', tiles: [
  { name: 'Village', scenePrompt: scene, rect: layout.a, svg: blended },
  { name: 'Volcano', scenePrompt: 'a volcano island with a river', rect: layout.b, svg: sk },
], blendMask: blendMask(layout), blendPrompt: 'one archipelago: the lagoon opens into the sea around the volcano' });
const world = composeWorldSvg(res.svg, [{ svg: blended, rect: layout.a }, { svg: sk, rect: layout.b }]);
fs.writeFileSync(`${out}/p9_world.svg`, world);
console.log(`p9_world: ${XMLValidator.validate(world) === true ? 'valid' : 'INVALID'} ${world.length} chars ${((Date.now() - t0) / 1000).toFixed(0)}s`);
