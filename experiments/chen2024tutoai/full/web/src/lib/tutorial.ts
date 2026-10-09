// tool_3: P4.8 [tool_3 translate] -> tutorial_1 (mixed-media tutorial), plus HTML export.
import type { Dependencies, ObjectImage, Step, StepObjects, Tutorial, TutorialObject } from '../types';
import { formatTime } from './transcript';
import { layers } from './graph';

export function buildTutorial(input: {
  title: string;
  videoName: string;
  steps: Step[];
  thumbnails: Record<string, string>; // stepId -> dataUrl
  objects: TutorialObject[];
  objectImages: Record<string, ObjectImage>;
  stepObjects: StepObjects[];
  dependencies: Dependencies;
}): Tutorial {
  const steps = [...input.steps].sort((a, b) => a.start - b.start);
  const num = new Map(steps.map((s, i) => [s.id, i + 1]));
  const objsOf = new Map(input.stepObjects.map((so) => [so.stepId, so.objectIds]));
  const edges = input.dependencies.edges
    .filter((e) => num.has(e.from) && num.has(e.to))
    .map((e) => ({ from: num.get(e.from)!, to: num.get(e.to)! }));
  return {
    title: input.title || 'Untitled tutorial',
    videoName: input.videoName,
    objects: input.objects.map((o) => ({
      id: o.id,
      name: o.name,
      image: input.objectImages[o.id]?.dataUrl ?? null,
      usedIn: steps.filter((s) => (objsOf.get(s.id) ?? []).includes(o.id)).map((s) => num.get(s.id)!),
    })),
    steps: steps.map((s) => ({
      id: s.id,
      number: num.get(s.id)!,
      description: s.description,
      start: s.start,
      end: s.end,
      thumbnail: input.thumbnails[s.id] ?? null,
      objectIds: (objsOf.get(s.id) ?? []).filter((id) => input.objects.some((o) => o.id === id)),
      dependsOn: edges.filter((e) => e.to === num.get(s.id)).map((e) => e.from).sort((a, b) => a - b),
    })),
    edges,
  };
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function graphSvg(t: Tutorial): string {
  const deps: Dependencies = { nodes: t.steps.map((s) => String(s.number)), edges: t.edges.map((e) => ({ from: String(e.from), to: String(e.to) })) };
  const L = layers(deps);
  const cols: Record<number, string[]> = {};
  deps.nodes.forEach((n) => (cols[L[n]] ??= []).push(n));
  const pos: Record<string, { x: number; y: number }> = {};
  const maxRows = Math.max(1, ...Object.values(cols).map((c) => c.length));
  Object.entries(cols).forEach(([c, ns]) => ns.forEach((n, i) => (pos[n] = { x: 30 + Number(c) * 70, y: 30 + i * 56 + ((maxRows - ns.length) * 56) / 2 })));
  const w = 60 + (Object.keys(cols).length - 1) * 70;
  const h = 60 + (maxRows - 1) * 56;
  const lines = deps.edges.map((e) => {
    const a = pos[e.from], b = pos[e.to];
    return `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="#94a3b8" stroke-width="2" marker-end="url(#arr)"/>`;
  }).join('');
  const nodes = deps.nodes.map((n) => `<g><circle cx="${pos[n].x}" cy="${pos[n].y}" r="16" fill="#fff" stroke="#2563eb" stroke-width="2"/><text x="${pos[n].x}" y="${pos[n].y + 5}" text-anchor="middle" font-size="13" font-family="sans-serif" fill="#1e3a8a">${n}</text></g>`).join('');
  return `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg"><defs><marker id="arr" viewBox="0 0 10 10" refX="26" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,0L10,5L0,10z" fill="#94a3b8"/></marker></defs>${lines}${nodes}</svg>`;
}

/** Standalone HTML page; the video is referenced by file name, placed next to the HTML. */
export function tutorialToHtml(t: Tutorial): string {
  const objName = new Map(t.objects.map((o) => [o.id, o]));
  const objects = t.objects.map((o) => `<figure class="obj">${o.image ? `<img src="${o.image}" alt="${esc(o.name)}">` : '<div class="noimg"></div>'}<figcaption>${esc(o.name)}<small>${o.usedIn.length ? 'steps ' + o.usedIn.join(', ') : ''}</small></figcaption></figure>`).join('');
  const steps = t.steps.map((s) => `<section class="step" id="step-${s.number}">
  <div class="thumb">${s.thumbnail ? `<img src="${s.thumbnail}" alt="">` : ''}<button onclick="play(${s.start},${s.end})">▶ ${formatTime(s.start)}–${formatTime(s.end)}</button></div>
  <div><h3><span class="n">${s.number}</span> ${esc(s.description)}</h3>
  ${s.dependsOn.length ? `<p class="dep">After step ${s.dependsOn.map((d) => `<a href="#step-${d}">${d}</a>`).join(', ')}</p>` : '<p class="dep">Can start right away</p>'}
  <div class="chips">${s.objectIds.map((id) => objName.get(id)).filter(Boolean).map((o) => `<span class="chip">${o!.image ? `<img src="${o!.image}">` : ''}${esc(o!.name)}</span>`).join('')}</div></div>
</section>`).join('\n');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(t.title)}</title><style>
body{font-family:system-ui,sans-serif;max-width:960px;margin:2rem auto;padding:0 1rem;color:#0f172a}
video{width:100%;max-height:360px;background:#000;border-radius:8px;position:sticky;top:0;z-index:2}
.objs{display:flex;flex-wrap:wrap;gap:12px}.obj{margin:0;width:110px;text-align:center;font-size:13px}.obj img,.noimg{width:110px;height:90px;object-fit:contain;background:#f1f5f9;border-radius:6px}.obj small{display:block;color:#64748b}
.step{display:grid;grid-template-columns:240px 1fr;gap:16px;padding:16px 0;border-bottom:1px solid #e2e8f0}.thumb img{width:240px;border-radius:6px;display:block}.thumb button{margin-top:6px}
.n{display:inline-block;width:28px;height:28px;border-radius:50%;background:#2563eb;color:#fff;text-align:center;line-height:28px;font-size:14px;margin-right:6px}h3{margin:0 0 6px;font-size:17px}.dep{color:#64748b;margin:0 0 8px;font-size:14px}
.chip{display:inline-flex;align-items:center;gap:4px;border:1px solid #cbd5e1;border-radius:999px;padding:2px 8px 2px 2px;margin:2px;font-size:13px}.chip img{width:22px;height:22px;border-radius:50%;object-fit:cover}
</style></head><body><h1>${esc(t.title)}</h1>
<video id="v" src="${esc(t.videoName)}" controls></video>
<h2>What you need</h2><div class="objs">${objects}</div>
<h2>Step dependencies</h2>${graphSvg(t)}
<h2>Steps</h2>${steps}
<script>let stopAt=null;const v=document.getElementById('v');function play(a,b){v.currentTime=a;stopAt=b;v.play()}v.addEventListener('timeupdate',()=>{if(stopAt!==null&&v.currentTime>=stopAt){v.pause();stopAt=null}})</script>
</body></html>`;
}
