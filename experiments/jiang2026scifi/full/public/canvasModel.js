// canvas (artifact graph): blocks and consistency links. Pure functions, no DOM,
// so the same module is used by the browser and by the tests.
// Process 1: [human expand] = addBlock / addLink; [human modify] = updateBlock / updateLink / remove*.

export const BLOCK_KINDS = ['world', 'story'];
export const LINK_TYPES = ['internal', 'temporal'];
export const RELATIONSHIP_TAGS = {
  internal: ['governed by', 'enabled by', 'constrained by', 'affected by', 'part of', 'conflicts with'],
  temporal: ['causes', 'leads to', 'foreshadows', 'reveals', 'resolves', 'contrasts with'],
};

let counter = 0;
const uid = (p) => `${p}${Date.now().toString(36)}${(counter++).toString(36)}`;

export function createCanvas() {
  return { version: 1, blocks: [], links: [] };
}

const bump = (c) => { c.version = (c.version || 1) + 1; return c; };

export function addBlock(canvas, kind, props = {}) {
  if (!BLOCK_KINDS.includes(kind)) throw new Error(`invalid block kind ${kind}`);
  const block = {
    id: props.id || uid('b'),
    kind,
    title: props.title || '',
    text: props.text || '',
    tags: props.tags || [],
    x: props.x ?? 80,
    y: props.y ?? (kind === 'world' ? 60 : 340),
  };
  canvas.blocks.push(block);
  bump(canvas);
  return block;
}

export function updateBlock(canvas, id, patch) {
  const b = canvas.blocks.find((x) => x.id === id);
  if (!b) throw new Error('block not found');
  Object.assign(b, patch);
  bump(canvas);
  return b;
}

/** Moving a block changes layout only; it does not create a new canvas version. */
export function moveBlock(canvas, id, x, y) {
  const b = canvas.blocks.find((v) => v.id === id);
  if (b) { b.x = Math.round(x); b.y = Math.round(y); }
}

export function removeBlock(canvas, id) {
  canvas.blocks = canvas.blocks.filter((b) => b.id !== id);
  canvas.links = canvas.links.filter((l) => l.from !== id && l.to !== id);
  bump(canvas);
}

/** Returns null if the link is allowed, otherwise a reason. */
export function linkProblem(canvas, from, to, type) {
  if (from === to) return 'a block cannot link to itself';
  const a = canvas.blocks.find((b) => b.id === from);
  const b = canvas.blocks.find((x) => x.id === to);
  if (!a || !b) return 'missing block';
  if (!LINK_TYPES.includes(type)) return 'invalid link type';
  if (type === 'temporal' && (a.kind !== 'story' || b.kind !== 'story')) {
    return 'temporal links connect storyline blocks';
  }
  if (type === 'internal' && a.kind === 'story' && b.kind === 'story') {
    return 'internal links connect worldbuilding to worldbuilding or storyline blocks';
  }
  const dup = canvas.links.some((l) => l.type === type &&
    ((l.from === from && l.to === to) || (type === 'internal' && l.from === to && l.to === from)));
  if (dup) return 'these blocks are already linked';
  if (type === 'temporal' && reaches(canvas, to, from)) return 'that would create a time loop';
  return null;
}

function reaches(canvas, start, goal) {
  const seen = new Set();
  const stack = [start];
  while (stack.length) {
    const cur = stack.pop();
    if (cur === goal) return true;
    if (seen.has(cur)) continue;
    seen.add(cur);
    for (const l of canvas.links) if (l.type === 'temporal' && l.from === cur) stack.push(l.to);
  }
  return false;
}

export function addLink(canvas, from, to, type, tag = '') {
  const problem = linkProblem(canvas, from, to, type);
  if (problem) throw new Error(problem);
  const link = { id: uid('l'), from, to, type, tag };
  canvas.links.push(link);
  bump(canvas);
  return link;
}

export function updateLink(canvas, id, patch) {
  const l = canvas.links.find((x) => x.id === id);
  if (!l) throw new Error('link not found');
  Object.assign(l, patch);
  bump(canvas);
  return l;
}

export function removeLink(canvas, id) {
  canvas.links = canvas.links.filter((l) => l.id !== id);
  bump(canvas);
}

export function exampleCanvas() {
  const c = createCanvas();
  const w1 = addBlock(c, 'world', { id: 'w1', title: 'Tidally locked moon', text: 'The colony moon Vesk always shows one face to its gas giant. Settlements cling to the twilight band between the burning dayside and the frozen nightside.', tags: ['Environment'], x: 60, y: 40 });
  const w2 = addBlock(c, 'world', { id: 'w2', title: 'Heat-rationing council', text: 'Warmth is the scarce resource. A council of engineers allocates heat from the geothermal taps to each district, and heat debt is inherited.', tags: ['Politics', 'Economy'], x: 330, y: 40 });
  const w3 = addBlock(c, 'world', { id: 'w3', title: 'Night-side creatures', text: 'Something on the frozen side moves the ice. Colonists call them the Drifters and are forbidden to cross the terminator line.', tags: ['Species'], x: 600, y: 40 });
  const s1 = addBlock(c, 'story', { id: 's1', title: 'The tap fails', text: 'The oldest geothermal tap in District 4 cracks. Mira, a junior heat engineer, is blamed and her family\'s heat debt doubles.', x: 60, y: 330 });
  const s2 = addBlock(c, 'story', { id: 's2', title: 'Crossing the line', text: '', x: 330, y: 330 });
  const s3 = addBlock(c, 'story', { id: 's3', title: 'The council falls', text: 'The council is forced to open the heat archives to every district, and the old allocation system ends.', x: 600, y: 330 });
  addLink(c, w1.id, w2.id, 'internal', 'constrained by');
  addLink(c, w1.id, s1.id, 'internal', 'governed by');
  addLink(c, w2.id, s1.id, 'internal', 'governed by');
  addLink(c, w2.id, s2.id, 'internal', 'governed by');
  addLink(c, w3.id, s2.id, 'internal', 'governed by');
  addLink(c, w2.id, s3.id, 'internal', 'part of');
  addLink(c, s1.id, s2.id, 'temporal', 'causes');
  addLink(c, s2.id, s3.id, 'temporal', 'leads to');
  c.version = 1;
  return c;
}
