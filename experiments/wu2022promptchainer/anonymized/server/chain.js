// Chain model, deterministic tools, and the executor.
// Names follow the design: tool_1 extract/modify/compose/execute/select, tool_2 decompose/translate/compose/select/modify,
// tool_3 execute, model_1/model_2 generate/assign/extract/expand.
import { callModel } from './model.js';
import { executeQuery } from './countries.js';

// ---------- Node type catalogue ----------
export const NODE_TYPES = {
  input: { ports: () => [], title: 'Chain input' },
  llm: { ports: (n) => extractVariables(n.config?.prompt || '').vars, title: 'LLM step' },
  split: { ports: () => ['text'], title: 'Split (decompose)' },
  join: { ports: () => ['items'], title: 'Join (compose)' },
  filter: { ports: () => ['items', 'labels'], title: 'Filter (select)' },
  toQuery: { ports: () => ['items'], title: 'To query (translate)' },
  api: { ports: () => ['query'], title: 'Country DB (API call)' },
  humanSelect: { ports: () => ['options'], title: 'Human select' },
  format: { ports: () => ['text'], title: 'Format (modify)' },
  output: { ports: () => ['value'], title: 'Chain output' },
};

// ---------- Process 2: tool_1 extract — prompt (r4) -> variables record (r5) ----------
export function extractVariables(prompt) {
  const vars = [];
  const re = /\{\{\s*([a-zA-Z_][\w]*)\s*\}\}/g;
  let m;
  while ((m = re.exec(prompt))) if (!vars.includes(m[1])) vars.push(m[1]);
  return { vars };
}

// ---------- Process 2: tool_1 modify — graph r3_1 + r5 -> r3_2 ----------
export function applyPorts(chain, nodeId) {
  const node = chain.nodes.find((n) => n.id === nodeId);
  if (!node) return chain;
  node.inputs = NODE_TYPES[node.type].ports(node);
  chain.edges = chain.edges.filter((e) => e.to !== nodeId || node.inputs.includes(e.port));
  return chain;
}

// ---------- Process 3: tool_1 compose — template (r4) + inputs (r6) -> filled prompt (r7) ----------
export function valueToText(v) {
  if (v == null) return '';
  if (Array.isArray(v)) return v.map((x, i) => `${i + 1}. ${valueToText(x)}`).join('\n');
  if (typeof v === 'object') return Object.entries(v).map(([k, x]) => `${k}: ${x}`).join(', ');
  return String(v);
}
export function composePrompt(template, inputs) {
  return template.replace(/\{\{\s*([a-zA-Z_][\w]*)\s*\}\}/g, (_, k) => valueToText(inputs[k]));
}

function modeSuffix(cfg) {
  switch (cfg.mode) {
    case 'classify':
      return `\n\nChoose exactly one category from this list: ${cfg.categories.join(' | ')}.\nReply with only the category name, nothing else.`;
    case 'extract':
      return '\n\nReturn only the extracted text, nothing else. If nothing applies, reply NONE.';
    case 'generate':
      if ((cfg.count || 1) > 1)
        return `\n\nProduce ${cfg.count} clearly different alternatives. Return ONLY a JSON array of ${cfg.count} strings.`;
      return '';
    default:
      return '';
  }
}

// Validation of generative / classification outputs.
function matchCategory(raw, categories) {
  const clean = raw.trim().replace(/^["'`*]+|["'`*.]+$/g, '').toLowerCase();
  const exact = categories.find((c) => c.toLowerCase() === clean);
  if (exact) return exact;
  const contained = categories.filter((c) => clean.includes(c.toLowerCase()));
  if (contained.length === 1) return contained[0];
  return null;
}
function parseJsonArray(raw) {
  const s = raw.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  const start = s.indexOf('[');
  const end = s.lastIndexOf(']');
  if (start < 0 || end < start) return null;
  try {
    const arr = JSON.parse(s.slice(start, end + 1));
    return Array.isArray(arr) && arr.length ? arr.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))) : null;
  } catch {
    return null;
  }
}

// One model call for one llm node with concrete (non-mapped) inputs.
async function callLlmOnce(cfg, inputs) {
  const filled = composePrompt(cfg.prompt || '', inputs);
  const prompt = filled + modeSuffix(cfg);
  const role = cfg.role || 'model_1';
  for (let attempt = 0; attempt < 2; attempt++) {
    const raw = await callModel({ role, prompt: attempt ? prompt + '\n\nYour previous reply was not in the required format. Follow the format exactly.' : prompt });
    if (cfg.mode === 'classify') {
      const label = matchCategory(raw, cfg.categories || []);
      if (label) return { filled, output: label };
      continue;
    }
    if (cfg.mode === 'generate' && (cfg.count || 1) > 1) {
      const arr = parseJsonArray(raw);
      if (arr) return { filled, output: arr };
      continue;
    }
    return { filled, output: raw };
  }
  throw new Error(cfg.mode === 'classify' ? `model output not in categories (${(cfg.categories || []).join(', ')})` : 'model output was not a valid JSON list');
}

// model_1 / model_2 generate | assign(classify) | extract | expand
export async function runModelNode(node, inputs) {
  const cfg = node.config || {};
  if (cfg.mode === 'classify' && !(cfg.categories || []).length) throw new Error('classify node has no categories');
  const each = cfg.each && Array.isArray(inputs[cfg.each]) ? cfg.each : null;
  if (!each) return callLlmOnce(cfg, inputs);
  const items = inputs[each];
  const results = await Promise.all(items.map((item) => callLlmOnce(cfg, { ...inputs, [each]: item })));
  return { filled: results.map((r) => r.filled).join('\n---\n'), output: results.map((r) => r.output) };
}

// ---------- Deterministic tools ----------
function cleanItem(s) {
  return s.replace(/^\s*(?:[-*•]|\d+[.)]|[a-z][.)])\s+/i, '').trim();
}
// tool_2 decompose
export function split(text, by = 'line') {
  if (Array.isArray(text)) text = text.join('\n');
  text = String(text ?? '');
  let parts;
  if (by === 'paragraph') parts = text.split(/\n\s*\n/);
  else if (by === 'sentence') parts = text.match(/[^.!?]+[.!?]+["')\]]*|[^.!?]+$/g) || [];
  else if (by === 'comma') parts = text.split(/,|;|\band\b/);
  else parts = text.split(/\n/);
  return parts.map(cleanItem).filter((s) => s && s.toUpperCase() !== 'NONE');
}
// tool_2 compose
export function join(items, cfg = {}) {
  const list = Array.isArray(items) ? items : [items];
  const tpl = cfg.template || '{{item}}';
  const sep = (cfg.separator ?? '\\n\\n').replace(/\\n/g, '\n');
  return list
    .map((it, i) => {
      const fields = typeof it === 'object' && it ? { ...it, item: valueToText(it) } : { item: it };
      fields.index = i + 1;
      const t = it && typeof it === 'object' && it.found === false && cfg.missingTemplate ? cfg.missingTemplate : tpl;
      return t.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => (fields[k] ?? ''));
    })
    .join(sep);
}
// tool select
export function filter(items, labels, cfg = {}) {
  const keep = String(cfg.keep || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  const ok = (l) => keep.includes(String(l).toLowerCase());
  if (Array.isArray(items)) {
    const ls = Array.isArray(labels) ? labels : items.map(() => labels);
    return items.filter((_, i) => ok(ls[i]));
  }
  return ok(Array.isArray(labels) ? labels[0] : labels) ? items : cfg.fallback || '';
}
// tool_2 translate: list of names -> query record
export function toQuery(items) {
  const names = (Array.isArray(items) ? items : split(items, 'comma')).map(String).filter(Boolean);
  return { op: 'lookup', names };
}
// tool_2 modify
export function format(text, cfg = {}) {
  let t = valueToText(text);
  t = (cfg.template || '{{text}}').replace(/\{\{\s*text\s*\}\}/g, t);
  t = t.replace(/\n{3,}/g, '\n\n').trim();
  if (cfg.wordCount) t += `\n\n(${t.split(/\s+/).filter(Boolean).length} words)`;
  return t;
}

// ---------- Graph helpers ----------
export function topoOrder(chain) {
  const indeg = Object.fromEntries(chain.nodes.map((n) => [n.id, 0]));
  for (const e of chain.edges) if (e.to in indeg) indeg[e.to]++;
  const q = chain.nodes.filter((n) => indeg[n.id] === 0).map((n) => n.id);
  const order = [];
  while (q.length) {
    const id = q.shift();
    order.push(id);
    for (const e of chain.edges.filter((e) => e.from === id)) if (--indeg[e.to] === 0) q.push(e.to);
  }
  if (order.length !== chain.nodes.length) throw new Error('chain has a cycle');
  return order;
}
export function downstreamOf(chain, nodeId) {
  const seen = new Set();
  const stack = [nodeId];
  while (stack.length) {
    const id = stack.pop();
    for (const e of chain.edges) if (e.from === id && !seen.has(e.to)) { seen.add(e.to); stack.push(e.to); }
  }
  return seen;
}

// ---------- tool_1 execute ----------
/**
 * executeChain(run, { overrides, cached, awaitSelection })
 * run.nodes[id] is updated in place so the client can poll progress.
 */
export async function executeChain(run, { overrides = {}, cached = {}, awaitSelection }) {
  const chain = run.chain;
  topoOrder(chain); // throws on cycles
  const done = {};
  const byId = Object.fromEntries(chain.nodes.map((n) => [n.id, n]));
  for (const n of chain.nodes) run.nodes[n.id] = { status: 'pending' };

  const compute = async (node) => {
    const st = run.nodes[node.id];
    const ports = NODE_TYPES[node.type]?.ports(node) || [];
    const inputs = {};
    for (const p of ports) {
      const edge = chain.edges.find((e) => e.to === node.id && e.port === p);
      if (!edge) throw new Error(`input "${p}" is not connected`);
      inputs[p] = await done[edge.from];
    }
    if (node.id in overrides) { Object.assign(st, { status: 'edited', output: overrides[node.id] }); return overrides[node.id]; }
    if (node.id in cached) { Object.assign(st, { status: 'cached', output: cached[node.id] }); return cached[node.id]; }
    st.status = 'running';
    st.startedAt = Date.now();
    const cfg = node.config || {};
    let out;
    switch (node.type) {
      case 'input': out = run.input; break;
      case 'llm': { const r = await runModelNode(node, inputs); st.filled = r.filled; out = r.output; break; }
      case 'split': out = split(inputs.text, cfg.by); break;
      case 'join': out = join(inputs.items, cfg); break;
      case 'filter': out = filter(inputs.items, inputs.labels, cfg); break;
      case 'toQuery': out = toQuery(inputs.items); break;
      case 'api': out = executeQuery(inputs.query); break;
      case 'humanSelect': {
        const options = Array.isArray(inputs.options) ? inputs.options : [inputs.options];
        st.status = 'waiting';
        st.options = options;
        out = await awaitSelection(node.id, options);
        break;
      }
      case 'format': out = format(inputs.text, cfg); break;
      case 'output': out = inputs.value; break;
      default: throw new Error(`unknown node type ${node.type}`);
    }
    Object.assign(st, { status: 'done', output: out, ms: Date.now() - st.startedAt });
    return out;
  };

  for (const id of topoOrder(chain)) {
    done[id] = compute(byId[id]).catch((e) => {
      // downstream nodes of a failed node are "blocked", the failed node itself is "error"
      Object.assign(run.nodes[id], e.upstream ? { status: 'blocked', error: e.message } : { status: 'error', error: e.message });
      throw Object.assign(new Error(`upstream step failed`), { upstream: true });
    });
    done[id].catch(() => {});
  }
  const results = await Promise.allSettled(Object.values(done));
  const outNode = chain.nodes.find((n) => n.type === 'output');
  const order = topoOrder(chain);
  const finalId = outNode ? outNode.id : order[order.length - 1];
  run.final = run.nodes[finalId]?.output ?? null;
  run.status = results.some((r) => r.status === 'rejected') ? 'error' : 'done';
  return run;
}
