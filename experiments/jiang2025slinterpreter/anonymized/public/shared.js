import d3 from '/d3.js';

export const NODE_COLOR = d3
  .scaleOrdinal()
  .domain(['library', 'task', 'capability', 'language', 'runtime'])
  .range(['#2f6fd0', '#d2691e', '#6a8f3d', '#8a6fbf', '#9a9a9a']);

export const CATEGORY_COLOR = d3
  .scaleOrdinal()
  .domain(['web', 'data', 'ml', 'devops', 'ui'])
  .range(['#2f6fd0', '#1f8a70', '#b2432f', '#7a5aa8', '#c08a1e']);

export const SCORE_SCALE = d3.scaleSequential(d3.interpolateYlGnBu).domain([0, 1]);

export async function getJSON(url) {
  const response = await fetch(url);
  const body = await response.json();
  if (!response.ok) throw new Error(body.error ?? response.statusText);
  return body;
}

export async function postJSON(url, payload) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload ?? {}),
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error ?? response.statusText);
  return body;
}

export function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (value !== undefined && value !== null) node.setAttribute(key, value);
  }
  for (const child of [].concat(children)) {
    if (child) node.append(child);
  }
  return node;
}

export function clear(node) {
  while (node.firstChild) node.firstChild.remove();
  return node;
}

export const fmt = (value, digits = 3) =>
  typeof value === 'number' && Number.isFinite(value) ? value.toFixed(digits) : '—';

/**
 * Two-component PCA by power iteration with deflation. Used wherever the design asks
 * [tool_2 translate] to turn the numeric feature collection r8 into a visual layout.
 */
export function pca2(vectors) {
  const n = vectors.length;
  if (n === 0) return [];
  const dim = vectors[0].length;
  const mean = new Float64Array(dim);
  for (const v of vectors) for (let i = 0; i < dim; i += 1) mean[i] += v[i] / n;
  const centred = vectors.map((v) => Float64Array.from(v, (x, i) => x - mean[i]));

  const component = (rows) => {
    let w = Float64Array.from({ length: dim }, (_, i) => Math.sin(i + 1));
    for (let iteration = 0; iteration < 120; iteration += 1) {
      const next = new Float64Array(dim);
      for (const row of rows) {
        let dot = 0;
        for (let i = 0; i < dim; i += 1) dot += row[i] * w[i];
        for (let i = 0; i < dim; i += 1) next[i] += dot * row[i];
      }
      let norm = Math.hypot(...next);
      if (norm === 0) return w;
      for (let i = 0; i < dim; i += 1) next[i] /= norm;
      w = next;
    }
    return w;
  };

  const w1 = component(centred);
  const deflated = centred.map((row) => {
    let dot = 0;
    for (let i = 0; i < dim; i += 1) dot += row[i] * w1[i];
    return Float64Array.from(row, (x, i) => x - dot * w1[i]);
  });
  const w2 = component(deflated);

  return centred.map((row) => {
    let x = 0;
    let y = 0;
    for (let i = 0; i < dim; i += 1) {
      x += row[i] * w1[i];
      y += row[i] * w2[i];
    }
    return [x, y];
  });
}

/** Shared node-link drawing used for r20, r23, r29/r30. */
export function drawGraph(container, graph, options = {}) {
  const {
    width = container.clientWidth || 520,
    height = options.height ?? 320,
    highlight = new Set(),
    labels = true,
    linkWidth = (link) => 1 + 3 * Math.min(1, Math.abs(link.weight ?? 0.3)),
    onNodeClick = null,
    charge = -220,
    distance = 70,
  } = options;

  clear(container);
  const svg = d3
    .select(container)
    .append('svg')
    .attr('viewBox', `0 0 ${width} ${height}`)
    .attr('width', '100%')
    .attr('height', height);

  const nodes = graph.nodes.map((node) => ({ ...node }));
  const index = new Map(nodes.map((node) => [node.id, node]));
  const links = graph.links
    .filter((link) => index.has(link.source) && index.has(link.target))
    .map((link) => ({ ...link, source: index.get(link.source), target: index.get(link.target) }));

  const simulation = d3
    .forceSimulation(nodes)
    .force('link', d3.forceLink(links).distance(distance).strength(0.6))
    .force('charge', d3.forceManyBody().strength(charge))
    .force('center', d3.forceCenter(width / 2, height / 2))
    .force('collide', d3.forceCollide(14))
    .stop();
  for (let i = 0; i < 220; i += 1) simulation.tick();

  const line = svg
    .append('g')
    .attr('stroke', '#b9c0cb')
    .selectAll('line')
    .data(links)
    .join('line')
    .attr('stroke-width', linkWidth)
    .attr('stroke', (d) => (d.added ? '#1f8a70' : '#b9c0cb'))
    .attr('stroke-dasharray', (d) => (d.relation === 'related_to' ? '3 3' : null))
    .attr('x1', (d) => d.source.x)
    .attr('y1', (d) => d.source.y)
    .attr('x2', (d) => d.target.x)
    .attr('y2', (d) => d.target.y);
  line.append('title').text((d) => `${d.source.id} —${d.relation}→ ${d.target.id}`);

  const group = svg
    .append('g')
    .selectAll('g')
    .data(nodes)
    .join('g')
    .attr('transform', (d) => `translate(${d.x},${d.y})`)
    .attr('class', 'graph-node')
    .style('cursor', onNodeClick ? 'pointer' : 'default')
    .on('click', (event, d) => onNodeClick?.(d));

  group
    .append('circle')
    .attr('r', (d) => (d.type === 'library' || d.type === 'task' ? 8 : 5))
    .attr('fill', (d) => NODE_COLOR(d.type))
    .attr('stroke', (d) => (highlight.has(d.id) ? '#111' : '#fff'))
    .attr('stroke-width', (d) => (highlight.has(d.id) ? 2.5 : 1));
  group.append('title').text((d) => `${d.id} (${d.type})`);

  if (labels) {
    group
      .append('text')
      .text((d) => d.id)
      .attr('x', 11)
      .attr('y', 4)
      .attr('font-size', 10)
      .attr('fill', '#2a2f37');
  }
  return svg.node();
}

export function legend(domain, scale) {
  return el(
    'div',
    { class: 'legend' },
    domain.map((key) =>
      el('span', { class: 'legend-item' }, [
        el('i', { style: `background:${scale(key)}` }),
        el('span', { text: key }),
      ]),
    ),
  );
}
