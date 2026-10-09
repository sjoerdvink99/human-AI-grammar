// [tool_1 translate] steps: idea_map + overview_mode -> overview_view (process 6),
// and focused_path -> focus_view (process 7).
/* global d3 */
import { distanceBand } from '/shared/distance.js';

const positionCache = new Map(); // keeps network positions stable between renders
let currentTransform = null;
let lastFitKey = null;

const short = (s, n = 28) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const distLabel = (l) => (l.distance == null ? '' : l.distance.toFixed(2));

/**
 * Render the overview_view.
 * @param {SVGSVGElement} svgEl
 * @param {{nodes:any[], links:any[]}} map
 * @param {'tree'|'network'|'timeline'} mode
 * @param {{selectedId?:string, finalId?:string, onSelect:(id:string)=>void}} opts
 */
export function renderOverview(svgEl, map, mode, opts) {
  const svg = d3.select(svgEl);
  svg.selectAll('*').remove();
  const { width, height } = svgEl.getBoundingClientRect();
  const g = svg.append('g');

  const zoom = d3.zoom().scaleExtent([0.2, 3]).on('zoom', (e) => {
    currentTransform = e.transform;
    g.attr('transform', e.transform);
  });
  svg.call(zoom).on('dblclick.zoom', null);

  let pos;
  if (mode === 'tree') pos = layoutTree(map);
  else if (mode === 'timeline') pos = layoutTimeline(map, g);
  else pos = layoutNetwork(map);

  const curve = mode === 'tree'
    ? (s, t) => `M${s.x},${s.y}C${(s.x + t.x) / 2},${s.y} ${(s.x + t.x) / 2},${t.y} ${t.x},${t.y}`
    : mode === 'timeline'
      ? (s, t) => {
        const mx = (s.x + t.x) / 2;
        const my = Math.min(s.y, t.y) - 30 - Math.abs(t.x - s.x) * 0.15;
        return `M${s.x},${s.y}Q${mx},${my} ${t.x},${t.y}`;
      }
      : (s, t) => `M${s.x},${s.y}L${t.x},${t.y}`;

  const links = g.append('g').selectAll('g').data(map.links).join('g');
  links.append('path')
    .attr('class', (l) => `link ${l.kind}`)
    .attr('d', (l) => curve(pos.get(l.source), pos.get(l.target)));
  links.filter((l) => l.kind === 'derived').append('text')
    .attr('class', 'link-label')
    .attr('text-anchor', 'middle')
    .attr('x', (l) => pos.get(l.source).x * 0.3 + pos.get(l.target).x * 0.7)
    .attr('y', (l) => pos.get(l.source).y * 0.3 + pos.get(l.target).y * 0.7 - 5)
    .text((l) => `${distLabel(l)} ${distanceBand(l.distance)}`);

  const nodes = g.append('g').selectAll('g').data(map.nodes).join('g')
    .attr('class', (n) => `node ${n.author}${n.id === opts.selectedId ? ' selected' : ''}${n.id === opts.finalId ? ' final' : ''}`)
    .attr('transform', (n) => `translate(${pos.get(n.id).x},${pos.get(n.id).y})`)
    .on('click', (e, n) => { e.stopPropagation(); opts.onSelect(n.id); });
  nodes.append('circle').attr('r', (n) => (n.author === 'task' ? 11 : 8));
  nodes.append('title').text((n) => `${n.title}\n\n${n.description}`);
  nodes.append('text')
    .attr('x', 13).attr('dy', '0.35em')
    .text((n) => (n.author === 'task' ? short(n.description, 40) : short(n.title)));

  // Fit to view when the mode or the set of nodes changes; otherwise keep the user's zoom.
  const fitKey = `${mode}:${map.nodes.length}:${Math.round(width)}x${Math.round(height)}`;
  if (fitKey !== lastFitKey || !currentTransform) {
    lastFitKey = fitKey;
    const xs = [...pos.values()].map((p) => p.x);
    const ys = [...pos.values()].map((p) => p.y);
    const [x0, x1] = [Math.min(...xs) - 30, Math.max(...xs) + 220];
    const [y0, y1] = [Math.min(...ys) - 60, Math.max(...ys) + 40];
    const k = Math.min(1.4, Math.min(width / (x1 - x0), height / (y1 - y0)));
    currentTransform = d3.zoomIdentity
      .translate((width - k * (x1 - x0)) / 2 - k * x0, (height - k * (y1 - y0)) / 2 - k * y0)
      .scale(k);
  }
  svg.call(zoom.transform, currentTransform);
}

function layoutTree(map) {
  const root = d3.stratify().id((n) => n.id).parentId((n) => n.parentId)(map.nodes);
  root.sort((a, b) => a.data.order - b.data.order);
  d3.tree().nodeSize([34, 240])(root);
  const pos = new Map();
  root.each((d) => pos.set(d.id, { x: d.y, y: d.x })); // horizontal tree
  return pos;
}

function layoutTimeline(map, g) {
  const lanes = { task: 0, ai: 1, human: 2 };
  const laneY = (a) => 80 + lanes[a] * 130;
  const sorted = [...map.nodes].sort((a, b) => a.order - b.order);
  const pos = new Map();
  sorted.forEach((n, i) => pos.set(n.id, { x: 40 + i * 150, y: laneY(n.author) + (i % 3) * 24 }));
  const labels = g.append('g');
  for (const [name, i] of Object.entries(lanes)) {
    labels.append('text').attr('class', 'lane-label').attr('x', -60).attr('y', laneY(name) + 4)
      .text(name === 'task' ? 'Task' : name === 'ai' ? 'AI' : 'Human');
    labels.append('line').attr('x1', -60).attr('x2', 40 + sorted.length * 150)
      .attr('y1', laneY(name) + 66).attr('y2', laneY(name) + 66).attr('stroke', '#eceef2');
  }
  return pos;
}

function layoutNetwork(map) {
  // Link length encodes conceptual distance for derived ideas.
  const nodes = map.nodes.map((n) => {
    const p = positionCache.get(n.id);
    return { id: n.id, x: p?.x, y: p?.y, fx: n.id === 'root' ? 0 : undefined, fy: n.id === 'root' ? 0 : undefined };
  });
  const links = map.links.map((l) => ({ ...l }));
  const sim = d3.forceSimulation(nodes)
    .force('link', d3.forceLink(links).id((d) => d.id)
      .distance((l) => (l.kind === 'derived' ? 70 + 330 * (l.distance ?? 0.5) : 230))
      .strength((l) => (l.kind === 'derived' ? 0.9 : 0.25)))
    .force('charge', d3.forceManyBody().strength(-260))
    .force('collide', d3.forceCollide(48))
    .stop();
  for (let i = 0; i < 300; i++) sim.tick();
  const pos = new Map();
  for (const n of nodes) {
    pos.set(n.id, { x: n.x, y: n.y });
    positionCache.set(n.id, { x: n.x, y: n.y });
  }
  return pos;
}

/**
 * Render the focus_view from focused_path.
 * @param {HTMLElement} el
 * @param {{focusedId:string, chain:any[], children:any[]}} path
 * @param {{onSelect:(id:string)=>void, onBack:()=>void}} opts
 */
export function renderFocus(el, path, opts) {
  el.innerHTML = '';
  const head = document.createElement('div');
  head.className = 'focus-head';
  const back = document.createElement('button');
  back.textContent = '← Back to overview';
  back.onclick = opts.onBack;
  const t = document.createElement('div');
  t.className = 'muted';
  t.textContent = 'How this idea came to be, from the design task to the focused idea, and what has been derived from it.';
  head.append(back, t);
  el.append(head);

  const chain = document.createElement('div');
  chain.className = 'chain';
  path.chain.forEach((n, i) => {
    if (i > 0) chain.append(arrow(n));
    chain.append(card(n, n.id === path.focusedId, opts.onSelect));
  });
  el.append(chain);

  if (path.children.length) {
    const h = document.createElement('h4');
    h.textContent = `Derived from the focused idea (${path.children.length})`;
    el.append(h);
    const kids = document.createElement('div');
    kids.className = 'children';
    for (const c of path.children) kids.append(card(c, false, opts.onSelect, true));
    el.append(kids);
  }
}

function arrow(n) {
  const a = document.createElement('div');
  a.className = 'step-arrow';
  let label = n.origin === 'derived'
    ? `${n.author === 'ai' ? 'AI analogy' : n.mode}<br>${n.distance != null ? `${n.distance.toFixed(2)} ${n.distanceKind === 'target' ? 'target' : 'measured'}` : ''}`
    : `${n.origin}${n.mode && n.mode !== 'initial' ? ` · ${n.mode}` : ''}`;
  a.innerHTML = `<span class="arrow">→</span><span>${label}</span>`;
  return a;
}

function card(n, focused, onSelect, withDistance = false) {
  const c = document.createElement('div');
  c.className = `card ${n.author}${focused ? ' focused' : ''}`;
  const h = document.createElement('h4');
  h.textContent = n.author === 'task' ? 'Design task' : n.title;
  const p = document.createElement('p');
  p.textContent = n.description + (withDistance && n.distance != null ? ` (distance ${n.distance.toFixed(2)})` : '');
  c.append(h, p);
  if (n.sketch) {
    const img = document.createElement('img');
    img.src = n.sketch;
    img.alt = `Sketch: ${n.title}`;
    c.append(img);
  }
  c.onclick = () => onSelect(n.id);
  return c;
}
