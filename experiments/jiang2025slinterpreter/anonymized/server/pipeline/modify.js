// process 3, step 5 — [tool_1 modify]
//   (r24_1 instruction record) + (r25_1 evaluation language) + (r5_1 graph) + ...  ->  (r5_2 graph) + ...
//
// Applies the edit record the human specified to the composed graph, producing the next version
// of the graph. r5_1 is never mutated: the earlier version stays available so that the loop of
// process 3 can revert to it and so that [tool_2 translate] can compare the two rounds.

const RELATIONS = new Set(['provides', 'requires', 'related_to', 'serves', 'written_in', 'runs_on']);
const OPS = new Set(['add_edge', 'remove_edge']);

/** Validates r24_1 and returns a normalised edit list. */
export function validateEdits(graph, record) {
  if (!record || !Array.isArray(record.edits) || record.edits.length === 0) {
    throw new Error('r24 needs at least one edit');
  }
  const ids = new Set(graph.nodes.map((node) => node.id));
  return record.edits.map((edit, i) => {
    const where = `edit ${i + 1}`;
    if (!OPS.has(edit.op)) throw new Error(`${where}: op must be add_edge or remove_edge`);
    if (!RELATIONS.has(edit.relation)) {
      throw new Error(`${where}: unknown relation ${JSON.stringify(edit.relation)}`);
    }
    if (!ids.has(edit.source)) throw new Error(`${where}: unknown node ${JSON.stringify(edit.source)}`);
    if (!ids.has(edit.target)) throw new Error(`${where}: unknown node ${JSON.stringify(edit.target)}`);
    if (edit.source === edit.target) throw new Error(`${where}: source and target are the same`);
    if (edit.relation === 'serves') {
      throw new Error(`${where}: 'serves' edges are what the model predicts and cannot be edited`);
    }
    return { op: edit.op, source: edit.source, target: edit.target, relation: edit.relation };
  });
}

export function modify(graph, record, rationale) {
  const edits = validateEdits(graph, record);
  const links = graph.links.map((link) => ({ ...link }));
  const applied = [];

  for (const edit of edits) {
    const matches = (link) =>
      link.relation === edit.relation &&
      ((link.source === edit.source && link.target === edit.target) ||
        (edit.relation === 'related_to' && link.source === edit.target && link.target === edit.source));
    if (edit.op === 'remove_edge') {
      const before = links.length;
      for (let i = links.length - 1; i >= 0; i -= 1) if (matches(links[i])) links.splice(i, 1);
      applied.push({ ...edit, effect: before === links.length ? 'no such edge' : 'removed' });
    } else {
      if (links.some(matches)) {
        applied.push({ ...edit, effect: 'already present' });
      } else {
        links.push({ source: edit.source, target: edit.target, relation: edit.relation, added: true });
        applied.push({ ...edit, effect: 'added' });
      }
    }
  }

  return {
    nodes: graph.nodes.map((node) => ({ ...node })),
    links,
    heldOut: graph.heldOut.map((edge) => ({ ...edge })),
    round: (graph.round ?? 1) + 1,
    edits: applied,
    rationale: typeof rationale === 'string' ? rationale : '',
  };
}
