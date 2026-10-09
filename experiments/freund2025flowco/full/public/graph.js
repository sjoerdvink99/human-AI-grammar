// Process 1 — [human compose]: SVG node-link editor for the analysis graph.
import { esc, shortSummary } from './util.js';

const W = 190, H = 66;
const KIND_COLOR = { load: '#1c7ed6', transform: '#7048e8', analyze: '#0ca678', plot: '#f76707' };
const NS = 'http://www.w3.org/2000/svg';

export class GraphEditor {
  constructor(svg, { onChange, onSelect }) {
    this.svg = svg;
    this.nodesG = svg.querySelector('#nodes');
    this.edgesG = svg.querySelector('#edges');
    this.dragEdge = svg.querySelector('#drag-edge');
    this.onChange = onChange;   // (graph) => persist
    this.onSelect = onSelect;   // (nodeId|null)
    this.graph = { nodes: [], edges: [] };
    this.selected = null;       // {type:'node'|'edge', id}
    this.interacting = false;
    svg.addEventListener('pointerdown', e => { if (e.target === svg) this.select(null); });
    window.addEventListener('keydown', e => {
      if ((e.key === 'Delete' || e.key === 'Backspace') && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) this.deleteSelected();
    });
  }

  setGraph(graph) {
    if (this.interacting) return;
    this.graph = structuredClone(graph);
    if (this.selected?.type === 'node' && !this.graph.nodes.some(n => n.id === this.selected.id)) this.select(null);
    this.render();
  }

  structure() {
    return {
      nodes: this.graph.nodes.map(({ id, label, kind, x, y }) => ({ id, label, kind, x: Math.round(x), y: Math.round(y) })),
      edges: this.graph.edges.map(({ from, to }) => ({ from, to })),
    };
  }

  commit() { this.onChange(this.structure()); }

  addNode(id, kind) {
    const label = { load: 'Load data', transform: 'Transform', analyze: 'Analyze', plot: 'Plot' }[kind];
    let x = 40 + (this.graph.nodes.length % 4) * (W + 40), y = 40 + Math.floor(this.graph.nodes.length / 4) * (H + 50);
    const sel = this.selected?.type === 'node' && this.graph.nodes.find(n => n.id === this.selected.id);
    if (sel) { x = sel.x + W + 50; y = sel.y; }
    while (this.graph.nodes.some(n => Math.abs(n.x - x) < 40 && Math.abs(n.y - y) < 40)) y += H + 30;
    this.graph.nodes.push({ id, label, kind, x, y });
    if (sel) this.graph.edges.push({ from: sel.id, to: id });
    this.selected = { type: 'node', id };
    this.render();
    this.commit();
    this.onSelect(id);
    this.nodesG.querySelector(`[data-id="${id}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  deleteSelected() {
    const s = this.selected;
    if (!s) return;
    if (s.type === 'node') {
      const n = this.graph.nodes.find(x => x.id === s.id);
      if (n && (n.code || n.requirement) && !confirm(`Delete "${n.label}" and its requirement and code?`)) return;
      this.graph.nodes = this.graph.nodes.filter(n => n.id !== s.id);
      this.graph.edges = this.graph.edges.filter(e => e.from !== s.id && e.to !== s.id);
    } else {
      const [from, to] = s.id.split('>');
      this.graph.edges = this.graph.edges.filter(e => !(e.from === from && e.to === to));
    }
    this.select(null);
    this.render();
    this.commit();
  }

  autoLayout() {
    const depth = {};
    const parents = id => this.graph.edges.filter(e => e.to === id).map(e => e.from);
    const d = id => depth[id] ?? (depth[id] = Math.max(-1, ...parents(id).map(d)) + 1);
    this.graph.nodes.forEach(n => d(n.id));
    const rows = {};
    for (const n of this.graph.nodes) {
      const col = depth[n.id];
      rows[col] = (rows[col] || 0) + 1;
      n.x = 40 + col * (W + 60);
      n.y = 40 + (rows[col] - 1) * (H + 40);
    }
    this.render();
    this.commit();
  }

  select(sel) {
    this.selected = sel;
    this.render();
    this.onSelect(sel?.type === 'node' ? sel.id : null);
  }

  rename(id, label) {
    const n = this.graph.nodes.find(x => x.id === id);
    if (n && label && n.label !== label) { n.label = label; this.render(); this.commit(); }
  }

  render() {
    document.getElementById('empty-hint').classList.toggle('hidden', this.graph.nodes.length > 0);
    const byId = new Map(this.graph.nodes.map(n => [n.id, n]));
    this.edgesG.innerHTML = '';
    for (const e of this.graph.edges) {
      const a = byId.get(e.from), b = byId.get(e.to);
      if (!a || !b) continue;
      const d = edgePath(a.x + W, a.y + H / 2, b.x, b.y + H / 2);
      const id = `${e.from}>${e.to}`;
      const g = document.createElementNS(NS, 'g');
      g.innerHTML = `<path class="edge-hit" d="${d}"/><path class="edge${this.selected?.type === 'edge' && this.selected.id === id ? ' selected' : ''}" d="${d}"/>`;
      g.addEventListener('pointerdown', ev => { ev.stopPropagation(); this.select({ type: 'edge', id }); });
      this.edgesG.appendChild(g);
    }
    this.nodesG.innerHTML = '';
    for (const n of this.graph.nodes) this.nodesG.appendChild(this.renderNode(n));
    // size the SVG to its content so the canvas scrolls instead of hiding nodes
    const maxX = Math.max(0, ...this.graph.nodes.map(n => n.x + W)) + 80;
    const maxY = Math.max(0, ...this.graph.nodes.map(n => n.y + H)) + 80;
    this.svg.setAttribute('width', maxX);
    this.svg.setAttribute('height', maxY);
  }

  renderNode(n) {
    const g = document.createElementNS(NS, 'g');
    const sel = this.selected?.type === 'node' && this.selected.id === n.id;
    g.setAttribute('class', `node${sel ? ' selected' : ''}`);
    g.setAttribute('transform', `translate(${n.x},${n.y})`);
    g.dataset.id = n.id;
    const status = nodeStatus(n);
    const checks = (n.checks || []).filter(c => c.passed !== undefined);
    const failed = checks.filter(c => !c.passed).length;
    const label = n.label.length > 24 ? n.label.slice(0, 23) + '…' : n.label;
    g.innerHTML = `
      <rect class="body" width="${W}" height="${H}"/>
      <rect class="kindbar" x="0" y="0" width="6" height="${H}" fill="${KIND_COLOR[n.kind]}"/>
      <text class="kind" x="14" y="17">${esc(n.kind)} · ${esc(n.id)}</text>
      <text x="14" y="36" font-weight="600">${esc(label)}</text>
      <text class="summary" x="14" y="54">${esc(shortSummary(n))}${n.stale && n.requirement ? ' · changed' : ''}</text>
      <circle class="status" cx="${W - 14}" cy="14" r="6" fill="${status.color}"><title>${status.title}</title></circle>
      ${checks.length ? `<text class="summary" x="${W - 12}" y="54" text-anchor="end" fill="${failed ? '#e03131' : '#2f9e44'}">${failed ? `✗ ${failed}` : `✓ ${checks.length}`}</text>` : ''}
      <circle class="port" cx="${W}" cy="${H / 2}" r="6"/>`;
    g.addEventListener('pointerdown', ev => this.startDrag(ev, n));
    g.querySelector('.port').addEventListener('pointerdown', ev => { ev.stopPropagation(); this.startConnect(ev, n); });
    g.addEventListener('dblclick', () => {
      const v = prompt('Rename step', n.label);
      if (v?.trim()) this.rename(n.id, v.trim());
    });
    return g;
  }

  point(ev) {
    const r = this.svg.getBoundingClientRect(); // includes scroll offset of the wrapper
    return { x: ev.clientX - r.left, y: ev.clientY - r.top };
  }

  startDrag(ev, n) {
    ev.stopPropagation();
    if (this.selected?.id !== n.id) this.select({ type: 'node', id: n.id });
    const start = this.point(ev), ox = n.x, oy = n.y;
    let moved = false;
    this.interacting = true;
    const move = e => {
      const p = this.point(e);
      if (Math.abs(p.x - start.x) + Math.abs(p.y - start.y) > 3) moved = true;
      n.x = Math.max(0, ox + p.x - start.x); n.y = Math.max(0, oy + p.y - start.y);
      this.render();
    };
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
      this.interacting = false;
      if (moved) this.commit();
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  }

  startConnect(ev, a) {
    this.interacting = true;
    this.dragEdge.classList.remove('hidden');
    const sx = a.x + W, sy = a.y + H / 2;
    const targetAt = p => this.graph.nodes.find(n => n.id !== a.id && p.x >= n.x && p.x <= n.x + W && p.y >= n.y && p.y <= n.y + H);
    const move = e => {
      const p = this.point(e);
      this.dragEdge.setAttribute('d', edgePath(sx, sy, p.x, p.y));
      this.nodesG.querySelectorAll('.node').forEach(el => el.classList.toggle('drop-target', el.dataset.id === targetAt(p)?.id));
    };
    const up = e => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
      this.dragEdge.classList.add('hidden');
      this.interacting = false;
      const b = targetAt(this.point(e));
      if (b && !this.graph.edges.some(x => x.from === a.id && x.to === b.id)) {
        this.graph.edges.push({ from: a.id, to: b.id });
        this.commit();
      }
      this.render();
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  }
}

function edgePath(x1, y1, x2, y2) {
  const dx = Math.max(40, Math.abs(x2 - x1) / 2);
  return `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`;
}

export function nodeStatus(n) {
  if (n.result?.status === 'error') return { color: '#e03131', title: 'error' };
  if (n.result?.status === 'blocked') return { color: '#f08c00', title: 'blocked by an upstream error' };
  if (n.stale && n.requirement) return { color: '#fcc419', title: 'changed — rebuild to update requirement and code' };
  if (n.result?.status === 'ok') return { color: '#2f9e44', title: 'ran successfully' };
  return { color: '#adb5bd', title: 'not built yet' };
}
