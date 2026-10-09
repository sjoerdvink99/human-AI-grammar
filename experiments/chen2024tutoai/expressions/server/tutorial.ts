// [tool_3 translate]: the edited state -> tutorial_1 (artifact multimodal), a self-contained HTML document.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { current } from './current.ts';
import { framesDir } from './store.ts';
import type { DependencyGraph, Project, Step } from './types.ts';
import { formatTime } from './transcript.ts';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function frameDataUri(projectId: string, frameId: string | undefined): string | null {
  if (!frameId) return null;
  const file = join(framesDir(projectId), `${frameId}.jpg`);
  if (!existsSync(file)) return null;
  return `data:image/jpeg;base64,${readFileSync(file).toString('base64')}`;
}

/** Topological depth of each step (longest path from a root); ties keep video order. */
export function layers(steps: Step[], g: DependencyGraph): Map<string, number> {
  const depth = new Map(steps.map((s) => [s.id, 0]));
  const order = steps.map((s) => s.id);
  for (let iter = 0; iter < order.length; iter++) {
    let changed = false;
    for (const e of g.edges) {
      const d = (depth.get(e.from) ?? 0) + 1;
      if (d > (depth.get(e.to) ?? 0) && d < order.length) {
        depth.set(e.to, d);
        changed = true;
      }
    }
    if (!changed) break;
  }
  return depth;
}

function graphSvg(steps: Step[], g: DependencyGraph): string {
  const depth = layers(steps, g);
  const cols = new Map<number, string[]>();
  for (const s of steps) {
    const d = depth.get(s.id) ?? 0;
    cols.set(d, [...(cols.get(d) ?? []), s.id]);
  }
  const W = 150, H = 44, GX = 60, GY = 16, TOP = 40;
  const pos = new Map<string, { x: number; y: number }>();
  for (const [d, ids] of cols) ids.forEach((id, i) => pos.set(id, { x: 10 + d * (W + GX), y: TOP + i * (H + GY) }));
  const width = 20 + (Math.max(0, ...cols.keys()) + 1) * (W + GX);
  const height = TOP + 10 + Math.max(1, ...[...cols.values()].map((c) => c.length)) * (H + GY);
  const num = new Map(steps.map((s, i) => [s.id, i + 1]));
  const edges = g.edges
    .map((e) => {
      const a = pos.get(e.from), b = pos.get(e.to);
      if (!a || !b) return '';
      const x1 = a.x + W, y1 = a.y + H / 2, x2 = b.x, y2 = b.y + H / 2;
      const top = Math.min(a.y, b.y) - TOP;
      const d =
        x2 - x1 > GX + 1
          ? `M${a.x + W / 2},${a.y} C${a.x + W / 2},${top} ${b.x + W / 2},${top} ${b.x + W / 2},${b.y}`
          : `M${x1},${y1} C${x1 + 30},${y1} ${x2 - 30},${y2} ${x2},${y2}`;
      return `<path d="${d}" fill="none" stroke="#8a8f98" stroke-width="1.5" marker-end="url(#arr)"/>`;
    })
    .join('');
  const nodes = steps
    .map((s) => {
      const p = pos.get(s.id)!;
      const t = s.title.length > 22 ? s.title.slice(0, 21) + '…' : s.title;
      return `<g><rect x="${p.x}" y="${p.y}" width="${W}" height="${H}" rx="8" fill="#fff" stroke="#3b6fd8"/><text x="${p.x + 10}" y="${p.y + 27}" font-size="12" font-family="system-ui"><tspan font-weight="700">${num.get(s.id)}.</tspan> ${esc(t)}</text></g>`;
    })
    .join('');
  return `<svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg"><defs><marker id="arr" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#8a8f98"/></marker></defs>${edges}${nodes}</svg>`;
}

export function renderTutorial(p: Project): string {
  const c = current(p);
  const num = new Map(c.steps.map((s, i) => [s.id, i + 1]));
  const objName = new Map(c.objects.map((o) => [o.id, o.name]));

  const objectCards = c.objects
    .map((o) => {
      const frameId = p.object_images_1[o.id] ?? c.regions.find((r) => r.objectId === o.id)?.frameId;
      const uri = frameDataUri(p.id, frameId);
      const region = c.regions.find((r) => r.objectId === o.id && r.frameId === frameId);
      let img = '<div class="cropwrap"></div>';
      if (uri && region) {
        const [x0, y0, x1, y1] = region.box;
        const w = x1 - x0, h = y1 - y0;
        // Crop by scaling the full frame inside a fixed box and offsetting it.
        const ar = (w * (p.video_1?.width || 16)) / (h * (p.video_1?.height || 9));
        const size = ar >= 1 ? 'width:100%' : 'height:100%';
        img = `<div class="cropwrap"><div class="crop" style="aspect-ratio:${ar.toFixed(4)};${size}"><img src="${uri}" style="width:${100 / w}%;height:${100 / h}%;left:${(-x0 / w) * 100}%;top:${(-y0 / h) * 100}%" alt="${esc(o.name)}"></div></div>`;
      } else if (uri) {
        img = `<div class="cropwrap"><img src="${uri}" style="width:100%;height:100%;object-fit:cover" alt="${esc(o.name)}"></div>`;
      }
      return `<figure class="obj">${img}<figcaption><b>${esc(o.name)}</b>${o.note ? `<br><span>${esc(o.note)}</span>` : ''}</figcaption></figure>`;
    })
    .join('');

  const stepBlocks = c.steps
    .map((s, i) => {
      const thumbId = p.thumbnails_1[s.id] ?? p.thumbnail_candidates_1?.find((t) => t.stepId === s.id)?.frameIds[0];
      const uri = frameDataUri(p.id, thumbId);
      const uses = c.stepObjects.find((so) => so.stepId === s.id)?.objectIds ?? [];
      const needs = c.dependencies.edges.filter((e) => e.to === s.id).map((e) => e.from);
      return `<section class="step" id="${s.id}">
  ${uri ? `<img class="thumb" src="${uri}" alt="Step ${i + 1}">` : '<div class="thumb empty"></div>'}
  <div class="body">
    <h2><span class="n">${i + 1}</span>${esc(s.title)}</h2>
    <p>${esc(s.description)}</p>
    ${uses.length ? `<p class="uses">Uses: ${uses.map((o) => `<span class="chip">${esc(objName.get(o) ?? o)}</span>`).join(' ')}</p>` : ''}
    ${needs.length ? `<p class="needs">After step ${needs.map((n) => `<a href="#${n}">${num.get(n)}</a>`).join(', ')}</p>` : ''}
    <p class="time">Video ${formatTime(s.start)}–${formatTime(s.end)}</p>
  </div>
</section>`;
    })
    .join('\n');

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(p.name)}</title>
<style>
body{font-family:system-ui,-apple-system,sans-serif;max-width:900px;margin:2rem auto;padding:0 1rem;color:#1d2330;line-height:1.5}
h1{margin-bottom:.2rem} .sub{color:#667;margin-top:0}
.objs{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:12px}
.obj{margin:0;border:1px solid #e3e6ec;border-radius:10px;overflow:hidden;background:#fafbfc}
.cropwrap{width:100%;aspect-ratio:1;display:flex;align-items:center;justify-content:center;background:#eef0f4;overflow:hidden}
.crop{position:relative;overflow:hidden}
.crop img{position:absolute;max-width:none}
figcaption{padding:6px 8px;font-size:13px} figcaption span{color:#667}
.step{display:flex;gap:16px;border-top:1px solid #e3e6ec;padding:18px 0}
.thumb{width:280px;aspect-ratio:16/9;object-fit:cover;border-radius:8px;flex:none;background:#eef0f4}
.step h2{font-size:1.15rem;margin:0 0 .3rem} .n{display:inline-block;background:#3b6fd8;color:#fff;border-radius:50%;width:1.6em;height:1.6em;text-align:center;line-height:1.6em;margin-right:.5em;font-size:.9em}
.chip{display:inline-block;background:#eaf0fc;color:#244a9a;border-radius:10px;padding:0 8px;font-size:13px;margin:2px}
.uses,.needs,.time{font-size:13px;color:#556;margin:.3rem 0}
.graph{overflow-x:auto;border:1px solid #e3e6ec;border-radius:10px;padding:8px}
@media (max-width:640px){.step{flex-direction:column}.thumb{width:100%}}
</style></head><body>
<h1>${esc(p.name)}</h1>
<p class="sub">${c.steps.length} steps · ${c.objects.length} things you need</p>
<h2>You will need</h2>
<div class="objs">${objectCards || '<p>No objects.</p>'}</div>
<h2>Step order</h2>
<div class="graph">${graphSvg(c.steps, c.dependencies)}</div>
<h2>Steps</h2>
${stepBlocks}
</body></html>`;
}
