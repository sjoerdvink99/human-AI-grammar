// End-to-end smoke test of the model steps against a running server (npm run dev:server).
// Uses a synthetic "photo" of a prototype: gray body, red handle, blue container.
import { Resvg } from '@resvg/resvg-js';
import { writeFileSync, mkdirSync } from 'node:fs';

const W = 480, H = 360;
const png = (svg: string) => 'data:image/png;base64,' + new Resvg(svg).render().asPng().toString('base64');
const photo = png(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#d8d4cc"/>
<rect x="140" y="120" width="220" height="110" rx="20" fill="#888"/><rect x="60" y="140" width="90" height="40" rx="12" fill="#d62020"/>
<rect x="250" y="80" width="90" height="60" rx="10" fill="#2050d0"/></svg>`);
const mask = (x: number, y: number, w: number, h: number) =>
  png(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="white"/></svg>`);
const post = async (url: string, body: unknown) => {
  const t = Date.now();
  const r = await fetch('http://localhost:8787' + url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json();
  console.log(url, r.status, ((Date.now() - t) / 1000).toFixed(0) + 's', j.error ?? j.description ?? '');
  if (!r.ok) throw new Error(j.error);
  return j;
};
mkdirSync('.tmp', { recursive: true });
const m1 = await post('/api/model1/generate', { captured_image: photo, styled_prompt: 'A cordless handheld vacuum for car interiors. minimalist style', width: W, height: H });
writeFileSync('.tmp/initial.svg', m1.initial_scheme);
const m2 = await post('/api/model2/inpaint', {
  base: m1.initial_scheme, width: W, height: H, control_weight: 0.65,
  regions: [
    { id: 'red', prompt: 'The red part is an ergonomic grip with soft rubber texture', mask_png: mask(53, 133, 104, 54), bbox: { x: 53, y: 133, w: 104, h: 54 } },
    { id: 'blue', prompt: 'The blue part is a transparent dust container', mask_png: mask(243, 73, 104, 74), bbox: { x: 243, y: 73, w: 104, h: 74 } },
  ],
});
writeFileSync('.tmp/candidate.svg', m2.scheme);
const m3 = await post('/api/model3/drag', { scheme: m2.scheme, width: W, height: H, anchors: [{ x: 300, y: 85 }], displacements: [{ dx: 0, dy: -40 }] });
writeFileSync('.tmp/adjusted.svg', m3.adjusted_scheme);
for (const f of ['initial', 'candidate', 'adjusted']) {
  const { readFileSync } = await import('node:fs');
  writeFileSync(`.tmp/${f}.png`, new Resvg(readFileSync(`.tmp/${f}.svg`, 'utf8')).render().asPng());
}
console.log('ok');
