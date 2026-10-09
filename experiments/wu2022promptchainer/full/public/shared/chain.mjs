// Shared chain model: used by the browser (public/app.js) and the server (server/engine.mjs).
// Grammar: chain (artifact graph), node_prompt (instruction language), input_handles (artifact record).

export const NODE_TYPES = {
  input: { label: 'Input', actor: 'tool_1', color: '#64748b' },
  output: { label: 'Output', actor: 'tool_1', color: '#64748b' },
  placeholder: { label: 'Placeholder', actor: 'human', color: '#a3a3a3' },
  llm: { label: 'LLM (model_1)', actor: 'model_1', color: '#7c3aed' },
  toxicity: { label: 'Toxicity classifier (model_2)', actor: 'model_2', color: '#db2777' },
  filter: { label: 'Filter (tool_1 select)', actor: 'tool_1', color: '#0891b2' },
  js: { label: 'JavaScript (tool_2)', actor: 'tool_2', color: '#ca8a04' },
  api: { label: 'External API (tool_3)', actor: 'tool_3', color: '#16a34a' },
  human_select: { label: 'Human select', actor: 'human', color: '#ea580c' },
};

const PLACEHOLDER_RE = /\{\{\s*([A-Za-z_][\w]*)\s*\}\}/g;

/** tool_1 extract: node_prompt -> input_handles */
export function extractHandles(prompt = '') {
  const names = [];
  for (const m of prompt.matchAll(PLACEHOLDER_RE)) if (!names.includes(m[1])) names.push(m[1]);
  return names;
}

/** Text form of any value flowing through a chain. */
export function asText(v) {
  if (v == null) return '';
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) return v.map(asText).join('\n');
  return JSON.stringify(v, null, 2);
}

/** tool_1 compose: node_prompt + test_input -> filled_prompt */
export function fillTemplate(prompt = '', values = {}) {
  return prompt.replace(PLACEHOLDER_RE, (_, name) => asText(values[name]));
}

/** Input handle names for any node type. */
export function handlesOf(node) {
  switch (node.type) {
    case 'input': return [];
    case 'output': return ['value'];
    case 'placeholder': return ['in'];
    case 'llm': return extractHandles(node.prompt);
    case 'toxicity': return ['text'];
    case 'filter': return ['value', 'label'];
    case 'js': return (node.inputs || []).filter(Boolean);
    case 'api': return ['query'];
    case 'human_select': return ['options'];
    default: return [];
  }
}

/** tool_1 modify: synchronise input handles with the prompt; returns chain_2 (new object). */
export function syncHandles(chain, nodeId) {
  const node = chain.nodes.find((n) => n.id === nodeId);
  if (!node) return chain;
  const handles = handlesOf(node);
  const nodes = chain.nodes.map((n) => (n.id === nodeId ? { ...n, inputs: handles } : n));
  const edges = chain.edges.filter((e) => e.to !== nodeId || handles.includes(e.toHandle));
  return { ...chain, nodes, edges };
}

export function newId(prefix = 'n') {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}`;
}

export function makeNode(type, extra = {}) {
  const base = { id: newId(type), type, title: NODE_TYPES[type]?.label || type, x: 80, y: 80, breakpoint: false };
  const defaults = {
    llm: { prompt: '{{input}}', categories: [], samples: 1, map: true },
    js: { inputs: ['input'], code: 'return inputs.input;' },
    filter: { allowed: [] },
    api: { service: 'music_search' },
    placeholder: { description: '' },
    input: { title: 'Chain input' },
    output: { title: 'Chain output' },
  };
  const node = { ...base, ...(defaults[type] || {}), ...extra };
  node.inputs = handlesOf(node);
  return node;
}

/** Topological order; throws on cycles. */
export function topoOrder(chain) {
  const indeg = new Map(chain.nodes.map((n) => [n.id, 0]));
  for (const e of chain.edges) if (indeg.has(e.to)) indeg.set(e.to, indeg.get(e.to) + 1);
  const queue = [...indeg].filter(([, d]) => d === 0).map(([id]) => id);
  const order = [];
  while (queue.length) {
    const id = queue.shift();
    order.push(id);
    for (const e of chain.edges.filter((x) => x.from === id)) {
      indeg.set(e.to, indeg.get(e.to) - 1);
      if (indeg.get(e.to) === 0) queue.push(e.to);
    }
  }
  if (order.length !== chain.nodes.length) throw new Error('Chain contains a cycle');
  return order;
}

/** All nodes reachable downstream of nodeId (inclusive). */
export function descendants(chain, nodeId) {
  const out = new Set([nodeId]);
  const stack = [nodeId];
  while (stack.length) {
    const id = stack.pop();
    for (const e of chain.edges) if (e.from === id && !out.has(e.to)) { out.add(e.to); stack.push(e.to); }
  }
  return out;
}

/** Split a generated list ("1. a\n2. b" / "- a" / "a, b") into items. Used by the JS presets. */
export function splitList(text) {
  const s = asText(text).trim();
  let lines = s.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 1 && lines[0].includes(',')) lines = lines[0].split(',');
  return lines.map((l) => l.replace(/^(\d+[.)]|[-*•])\s*/, '').trim()).filter(Boolean);
}
