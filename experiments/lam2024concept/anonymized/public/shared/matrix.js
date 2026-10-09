// tool_3 operations shared by server and browser (pure functions, no Node imports).

/**
 * P4 tool_3 select: r17 slice spec + dataset -> r14* slices {id, name, docIds}.
 * spec: { groupBy?: column, filterColumn?: column, filterValue?: string }
 */
export function makeSlices(rows, spec = {}, idColumn = 'id') {
  let pool = rows;
  let prefix = '';
  if (spec.filterColumn && spec.filterValue !== undefined && spec.filterValue !== '') {
    const want = String(spec.filterValue).toLowerCase();
    pool = rows.filter((r) => String(r[spec.filterColumn] ?? '').toLowerCase() === want);
    prefix = `${spec.filterColumn}=${spec.filterValue}`;
  }
  const slices = [{ id: 'all', name: prefix || 'All', docIds: pool.map((r) => String(r[idColumn])) }];
  if (spec.groupBy) {
    const groups = new Map();
    for (const r of pool) {
      const v = String(r[spec.groupBy] ?? '(empty)');
      if (!groups.has(v)) groups.set(v, []);
      groups.get(v).push(String(r[idColumn]));
    }
    [...groups.entries()]
      .sort((a, b) => b[1].length - a[1].length)
      .slice(0, 15)
      .forEach(([v, ids]) => slices.push({
        id: `${spec.groupBy}=${v}${prefix ? `&${prefix}` : ''}`,
        name: prefix ? `${v} (${prefix})` : v,
        column: spec.groupBy,
        value: v,
        docIds: ids,
      }));
  }
  return slices;
}

/**
 * P3/P4 tool_3 compose: concepts r4* + slices r14* + labels r13 -> r15 matrix table.
 * labels: { [conceptId]: { [docId]: 0|1 } }
 */
export function composeMatrix(concepts, slices, labels) {
  return {
    concepts: concepts.map((c) => ({ id: c.id, name: c.name })),
    slices: slices.map((s) => ({ id: s.id, name: s.name, size: s.docIds.length })),
    cells: concepts.map((c) => slices.map((s) => {
      const lab = labels[c.id] || {};
      const count = s.docIds.reduce((n, d) => n + (lab[d] ? 1 : 0), 0);
      return { conceptId: c.id, sliceId: s.id, count, size: s.docIds.length };
    })),
  };
}

export const NORMALIZATIONS = ['count', 'by_slice', 'by_concept'];

/** P5 tool_3 modify: r15 + r18 normalization -> r19 table with `value` in [0,1] and a display label. */
export function normalizeMatrix(matrix, mode = 'count') {
  const maxCount = Math.max(1, ...matrix.cells.flat().map((c) => c.count));
  // by_concept: share of the concept's matches (in the first, 'all' slice) that fall in this slice
  const rowTotals = matrix.cells.map((row) => Math.max(1, row[0]?.count || 0));
  return {
    ...matrix,
    mode,
    cells: matrix.cells.map((row, i) => row.map((c) => {
      let value, display;
      if (mode === 'by_slice') {
        value = c.size ? c.count / c.size : 0;
        display = `${Math.round(value * 100)}%`;
      } else if (mode === 'by_concept') {
        value = c.count / rowTotals[i];
        display = `${Math.round(value * 100)}%`;
      } else {
        value = c.count / maxCount;
        display = String(c.count);
      }
      return { ...c, value, display };
    })),
  };
}
