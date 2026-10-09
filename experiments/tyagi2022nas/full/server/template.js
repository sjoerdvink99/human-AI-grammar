// template: a template network of cells, nodes and candidate operations.
// Node 0 of each cell is the cell input; nodes 1..n are intermediate; node n is the cell output.
// Every pair i<j is an edge with a list of candidate operations. An "operation path" is edge+op.

export const OPS = ['linear', 'relu', 'tanh', 'skip', 'zero'];

let cellCounter = 0;
const nextCellId = () => `C${++cellCounter}`;

export const edgeKey = (cellId, from, to) => `${cellId}:${from}>${to}`;
export const pathKey = (eKey, op) => `${eKey}|${op}`;

function makeCell(nodes, id = nextCellId()) {
  const cell = { id, nodes, edges: [] };
  rebuildEdges(cell, null);
  return cell;
}

function rebuildEdges(cell, previous) {
  const old = new Map((previous || []).map((e) => [e.key, e]));
  cell.edges = [];
  for (let to = 1; to <= cell.nodes; to++) {
    for (let from = 0; from < to; from++) {
      const key = edgeKey(cell.id, from, to);
      cell.edges.push({ key, from, to, ops: old.get(key)?.ops ?? [...OPS] });
    }
  }
}

// [tool select]: load the template that corresponds to the chosen dataset.
export function defaultTemplateFor(dataset) {
  const { cells, nodes } = dataset.templateDefaults;
  return {
    version: 1,
    hidden: 8,
    inputs: dataset.features,
    classes: dataset.classes,
    cells: Array.from({ length: cells }, () => makeCell(nodes)),
  };
}

export function cloneTemplate(t) {
  return JSON.parse(JSON.stringify(t));
}

// [human modify]: edits applied in the network editor view. Returns a new template version.
export function applyEdit(template, edit) {
  const t = cloneTemplate(template);
  const cellIdx = t.cells.findIndex((c) => c.id === edit.cell);
  const cell = t.cells[cellIdx];
  const findEdge = () => {
    const e = cell?.edges.find((x) => x.key === edit.edge);
    if (!e) throw new Error('Unknown edge');
    return e;
  };
  switch (edit.type) {
    case 'addCell':
      t.cells.push(makeCell(edit.nodes ?? 3));
      break;
    case 'removeCell':
      if (t.cells.length <= 1) throw new Error('The template needs at least one cell');
      if (cellIdx < 0) throw new Error('Unknown cell');
      t.cells.splice(cellIdx, 1);
      break;
    case 'addNode':
      if (!cell) throw new Error('Unknown cell');
      if (cell.nodes >= 6) throw new Error('At most 6 nodes per cell');
      cell.nodes += 1;
      rebuildEdges(cell, cell.edges);
      break;
    case 'removeNode':
      if (!cell) throw new Error('Unknown cell');
      if (cell.nodes <= 1) throw new Error('A cell needs at least one node');
      cell.nodes -= 1;
      rebuildEdges(cell, cell.edges);
      break;
    case 'toggleOp': {
      const e = findEdge();
      if (e.ops.includes(edit.op)) {
        if (e.ops.length <= 1) throw new Error('An edge needs at least one operation');
        e.ops = e.ops.filter((o) => o !== edit.op);
      } else {
        e.ops = OPS.filter((o) => o === edit.op || e.ops.includes(o));
      }
      break;
    }
    case 'removePaths':
    case 'fixPaths':
    case 'restorePaths': {
      // selected_paths_1 -> template_3 (process 5)
      const byEdge = new Map();
      for (const p of edit.paths || []) {
        const [ek, op] = p.split('|');
        if (!byEdge.has(ek)) byEdge.set(ek, []);
        byEdge.get(ek).push(op);
      }
      for (const c of t.cells) {
        for (const e of c.edges) {
          const ops = byEdge.get(e.key);
          if (!ops) continue;
          if (edit.type === 'removePaths') {
            const left = e.ops.filter((o) => !ops.includes(o));
            if (left.length === 0) throw new Error(`Cannot remove every operation on edge ${e.key}`);
            e.ops = left;
          } else if (edit.type === 'fixPaths') {
            e.ops = OPS.filter((o) => ops.includes(o));
          } else {
            e.ops = [...OPS];
          }
        }
      }
      break;
    }
    default:
      throw new Error(`Unknown edit ${edit.type}`);
  }
  t.version = template.version + 1;
  return t;
}

export const allEdges = (t) => t.cells.flatMap((c) => c.edges);

// candidate_masks: per cell, per edge, a binary one-hot vector over the edge's ops.
export function randomMask(t, rng, restrict = null) {
  return t.cells.map((c) =>
    c.edges.map((e) => {
      const allowed = restrict?.[e.key]?.filter((o) => e.ops.includes(o));
      const choices = allowed && allowed.length ? allowed : e.ops;
      const op = rng.pick(choices);
      return e.ops.map((o) => (o === op ? 1 : 0));
    }),
  );
}

// [tool translate]: mask -> architecture (graph of chosen ops).
export function maskToArch(t, mask) {
  const cells = t.cells.map((c, ci) =>
    c.edges.map((e, ei) => {
      const m = mask[ci][ei];
      const k = m.indexOf(1);
      return { key: e.key, from: e.from, to: e.to, op: e.ops[k] };
    }),
  );
  return { sig: archSignature(cells), cells, templateVersion: t.version };
}

export function archToMask(t, arch, rng) {
  // Repairs an architecture to the current template (used after template edits).
  const chosen = new Map(arch.cells.flat().map((e) => [e.key, e.op]));
  return t.cells.map((c) =>
    c.edges.map((e) => {
      let op = chosen.get(e.key);
      if (!e.ops.includes(op)) op = rng.pick(e.ops);
      return e.ops.map((o) => (o === op ? 1 : 0));
    }),
  );
}

export function archSignature(cells) {
  return cells.map((edges) => edges.map((e) => `${e.key}=${e.op}`).join(',')).join(';');
}

export function archPaths(arch) {
  return arch.cells.flat().map((e) => pathKey(e.key, e.op));
}
