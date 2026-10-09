// tool_5 = data lineage calculation and provenance visualization (data side).
//   extractProvenance: result_tables_1 (+ execution lineage log) → provenance_1
//   selectTable      : provenance_1 + table_node_1 → selected_table_1

/**
 * @param {{id:string, name:string, version:number, op:string, detail:string, parents:string[], columns:string[], rows:any[][]}[]} resultTables
 * @returns {{nodes:{id,label,name,version,op,detail,depth,lane,isInput,isFinal}[], edges:{from,to,op}[]}}
 */
export function extractProvenance(resultTables) {
  const byId = new Map(resultTables.map((t) => [t.id, t]));
  const depth = new Map();
  const depthOf = (id, seen = new Set()) => {
    if (depth.has(id)) return depth.get(id);
    if (seen.has(id)) return 0;
    seen.add(id);
    const t = byId.get(id);
    const d = !t || !t.parents.length ? 0 : 1 + Math.max(...t.parents.map((p) => depthOf(p, seen)));
    depth.set(id, d);
    return d;
  };
  resultTables.forEach((t) => depthOf(t.id));
  const childCount = new Map();
  resultTables.forEach((t) => t.parents.forEach((p) => childCount.set(p, (childCount.get(p) || 0) + 1)));
  // latest version per name is "final"
  const latest = new Map();
  resultTables.forEach((t) => { if (!latest.has(t.name) || latest.get(t.name).version < t.version) latest.set(t.name, t); });
  const lanes = new Map();
  const nodes = resultTables.map((t) => {
    const d = depth.get(t.id);
    const lane = lanes.get(d) || 0;
    lanes.set(d, lane + 1);
    return {
      id: t.id,
      label: `${t.name} v${t.version}`,
      name: t.name,
      version: t.version,
      op: t.op,
      detail: t.detail || '',
      depth: d,
      lane,
      rows: t.rows.length,
      cols: t.columns.length,
      isInput: t.op === 'load',
      isFinal: latest.get(t.name) === t && !childCount.get(t.id),
    };
  });
  const edges = [];
  resultTables.forEach((t) => t.parents.forEach((p) => { if (byId.has(p)) edges.push({ from: p, to: t.id, op: t.op }); }));
  return { nodes, edges };
}

/** tool_5 select: the table version for a clicked node. */
export function selectTable(resultTables, nodeId) {
  return resultTables.find((t) => t.id === nodeId) || null;
}
