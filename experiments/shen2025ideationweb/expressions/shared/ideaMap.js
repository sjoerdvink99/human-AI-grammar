// idea_map: artifact graph — shared by server and browser (pure functions, no I/O).
//
// IdeaMap = { nodes: Idea[], links: Link[] }
// Idea = {
//   id, title, description,
//   author: 'task' | 'ai' | 'human',
//   origin: 'root' | 'initial' | 'standalone' | 'derived',
//   parentId: string | null,
//   distance: number | null,          // 0 (near) .. 1 (far) from parent
//   distanceKind: 'target' | 'computed' | null,
//   mode: string | null,              // creation request / creation mode / reasoning mode
//   sketch: string | null,            // PNG data URL (human sketch mode)
//   order: number, createdAt: string
// }
// Link = { source: id, target: id, kind: 'initial' | 'standalone' | 'derived', distance: number | null }

export const ROOT_ID = 'root';

let counter = 0;
function newId() {
  counter += 1;
  return `idea_${Date.now().toString(36)}_${counter.toString(36)}`;
}

/** [tool_1 compose] design_task + initial_ideas* -> idea_map */
export function composeIdeaMap(designTask, initialIdeas) {
  const root = {
    id: ROOT_ID,
    title: 'Design task',
    description: designTask,
    author: 'task',
    origin: 'root',
    parentId: null,
    distance: null,
    distanceKind: null,
    mode: null,
    sketch: null,
    order: 0,
    createdAt: new Date().toISOString(),
  };
  let map = { nodes: [root], links: [] };
  for (const idea of initialIdeas) {
    map = addIdea(map, { ...idea, author: 'ai', origin: 'initial', mode: 'initial' });
  }
  return map;
}

/**
 * [tool_1 modify] idea_map + new idea -> idea_map (new version of the same state).
 * Standalone and initial ideas hang off the root; derived ideas hang off their source.
 * Returns a new map object; the input is not mutated.
 */
export function addIdea(map, idea) {
  const parentId = idea.origin === 'derived' ? idea.parentId : ROOT_ID;
  if (!map.nodes.some((n) => n.id === parentId)) {
    throw new Error(`Unknown parent idea: ${parentId}`);
  }
  const node = {
    id: idea.id || newId(),
    title: String(idea.title).trim(),
    description: String(idea.description ?? '').trim(),
    author: idea.author,
    origin: idea.origin,
    parentId,
    distance: idea.distance ?? null,
    distanceKind: idea.distanceKind ?? null,
    mode: idea.mode ?? null,
    sketch: idea.sketch ?? null,
    order: map.nodes.reduce((m, n) => Math.max(m, n.order), 0) + 1,
    createdAt: new Date().toISOString(),
  };
  const link = { source: parentId, target: node.id, kind: idea.origin, distance: node.distance };
  return { nodes: [...map.nodes, node], links: [...map.links, link] };
}

export function getIdea(map, id) {
  return map.nodes.find((n) => n.id === id) || null;
}

/**
 * [tool_1 extract] idea_map + focused_idea -> focused_path
 * The chain from the root to the focused idea, plus the focused idea's direct children.
 */
export function extractPath(map, id) {
  const byId = new Map(map.nodes.map((n) => [n.id, n]));
  const focused = byId.get(id);
  if (!focused) throw new Error(`Unknown idea: ${id}`);
  const chain = [];
  let cur = focused;
  const seen = new Set();
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    chain.unshift(cur);
    cur = cur.parentId ? byId.get(cur.parentId) : null;
  }
  const children = map.nodes.filter((n) => n.parentId === id);
  const ids = new Set([...chain, ...children].map((n) => n.id));
  return {
    focusedId: id,
    chain,
    children,
    links: map.links.filter((l) => ids.has(l.source) && ids.has(l.target)),
  };
}

/** [tool_1 extract] idea_map + chosen_idea -> final_solution_1 */
export function extractFinal(map, id) {
  const idea = getIdea(map, id);
  if (!idea) throw new Error(`Unknown idea: ${id}`);
  if (idea.origin === 'root') throw new Error('The design task itself cannot be chosen as the final solution.');
  const v = { title: idea.title, description: idea.description, savedAt: new Date().toISOString() };
  return { sourceId: id, version: 1, title: v.title, description: v.description, sketch: idea.sketch, history: [v] };
}

/** [human modify] final_solution_n -> final_solution_n+1 (earlier versions kept) */
export function reviseFinal(finalSolution, { title, description }) {
  const t = String(title ?? '').trim();
  if (!t) throw new Error('The final solution needs a title.');
  const v = { title: t, description: String(description ?? '').trim(), savedAt: new Date().toISOString() };
  return {
    ...finalSolution,
    version: finalSolution.version + 1,
    title: v.title,
    description: v.description,
    history: [...finalSolution.history, v],
  };
}

/** Short text listing of the map, used to give models the idea_map in context. */
export function describeMap(map) {
  return map.nodes
    .filter((n) => n.origin !== 'root')
    .map((n) => `- [${n.id}] ${n.title}: ${n.description}`)
    .join('\n');
}
