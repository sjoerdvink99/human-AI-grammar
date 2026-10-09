// tool_2: graph-editing tools. Deterministic functions the chat model calls through graph_edit_calls.
import { state, getNode, newNode, nextNodeId, NODE_KINDS, topoOrder, childrenOf } from './state.js';

export const EDIT_OPS = ['add_node', 'remove_node', 'update_node', 'add_edge', 'remove_edge'];

export const TOOL_DOC = `Graph-editing tools (return a list of calls, applied in order):
- add_node {ref, label, kind, inputs, change}: create a step. ref is a temporary name (e.g. "new1") usable as an id by later calls; inputs lists ids/refs of input nodes; change describes what the new step should do.
- remove_node {id}: delete a step and its links.
- update_node {id, label?, kind?, change}: change a step. change says in words what must change (e.g. "use a blue-orange palette"); the step's requirement and code are rewritten from it on the next build.
- add_edge {from, to}: make "from" an input of "to".
- remove_edge {from, to}: remove that dependency.
kind is one of: ${NODE_KINDS.join(', ')}.`;

export const EDIT_CALLS_SCHEMA = {
  type: 'object',
  properties: {
    calls: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          op: { type: 'string', enum: EDIT_OPS },
          id: { type: 'string' }, ref: { type: 'string' }, label: { type: 'string' },
          kind: { type: 'string', enum: NODE_KINDS }, change: { type: 'string' },
          inputs: { type: 'array', items: { type: 'string' } },
          from: { type: 'string' }, to: { type: 'string' },
        },
        required: ['op'],
      },
    },
    reply: { type: 'string', description: 'one or two sentences telling the analyst what will change' },
  },
  required: ['calls', 'reply'],
};

function markStale(node, note) {
  node.stale = true;
  node.changeNote = node.changeNote ? `${node.changeNote}; ${note}` : note;
}

/**
 * [tool_2 execute]: apply graph_edit_calls to graph. Validates every call; on any invalid call
 * the graph is restored and an error is thrown.
 */
export function applyEditCalls(calls) {
  const backup = JSON.stringify(state.graph);
  const refs = {};
  const resolve = x => refs[x] || x;
  const need = (id, what) => { const n = getNode(resolve(id)); if (!n) throw new Error(`${what}: unknown node "${id}"`); return n; };
  const applied = [];
  try {
    for (const c of calls) {
      switch (c.op) {
        case 'add_node': {
          const id = nextNodeId();
          const inputs = (c.inputs || []).map(i => need(i, 'add_node input'));
          const x = inputs.length ? Math.max(...inputs.map(p => p.x)) + 220 : 80;
          const y = inputs.length ? inputs[0].y + 40 * childrenOf(inputs[0].id).length : 80 + 110 * state.graph.nodes.length;
          const n = newNode({ id, label: c.label || 'New step', kind: NODE_KINDS.includes(c.kind) ? c.kind : 'transform', x, y });
          if (c.change) n.changeNote = c.change;
          state.graph.nodes.push(n);
          for (const p of inputs) state.graph.edges.push({ from: p.id, to: id });
          if (c.ref) refs[c.ref] = id;
          applied.push(`added ${id} "${n.label}"`);
          break;
        }
        case 'remove_node': {
          const n = need(c.id, 'remove_node');
          for (const ch of childrenOf(n.id)) markStale(getNode(ch), `input "${n.label}" was removed`);
          state.graph.nodes = state.graph.nodes.filter(m => m.id !== n.id);
          state.graph.edges = state.graph.edges.filter(e => e.from !== n.id && e.to !== n.id);
          applied.push(`removed ${n.id} "${n.label}"`);
          break;
        }
        case 'update_node': {
          const n = need(c.id, 'update_node');
          if (c.label) n.label = c.label;
          if (c.kind && NODE_KINDS.includes(c.kind)) n.kind = c.kind;
          markStale(n, c.change || 'label or kind changed');
          applied.push(`updated ${n.id} "${n.label}"`);
          break;
        }
        case 'add_edge': {
          const a = need(c.from, 'add_edge'), b = need(c.to, 'add_edge');
          if (!state.graph.edges.some(e => e.from === a.id && e.to === b.id)) state.graph.edges.push({ from: a.id, to: b.id });
          markStale(b, `new input "${a.label}"`);
          applied.push(`linked ${a.id} → ${b.id}`);
          break;
        }
        case 'remove_edge': {
          const a = need(c.from, 'remove_edge'), b = need(c.to, 'remove_edge');
          state.graph.edges = state.graph.edges.filter(e => !(e.from === a.id && e.to === b.id));
          markStale(b, `input "${a.label}" removed`);
          applied.push(`unlinked ${a.id} → ${b.id}`);
          break;
        }
        default:
          throw new Error(`unknown operation ${c.op}`);
      }
    }
    topoOrder(); // reject cycles
    return applied;
  } catch (e) {
    state.graph = JSON.parse(backup);
    throw e;
  }
}
