// tool_1: extract (tables + demo_tables -> table_diffs) and compose (questions + answers -> chat_history)

const same = (a, b) => String(a ?? '') === String(b ?? '');

/**
 * tool_1 extract.
 * tables:      [{name, columns: string[], rows: any[][]}]
 * demoTables:  [{name, columns: [{id: number|null, name}], rows: [{id: number|null, cells: any[]}]}]
 *              column/row ids point at the original column/row index; null = added by the user.
 * Returns table_diffs: [{table, kind, ...}]
 */
export function extractDiffs(tables, demoTables) {
  const diffs = [];
  for (const demo of demoTables ?? []) {
    const orig = (tables ?? []).find((t) => t.name === demo.name);
    if (!orig) continue;
    const table = orig.name;
    const keptCols = new Set(demo.columns.filter((c) => c.id !== null && c.id !== undefined).map((c) => c.id));
    orig.columns.forEach((name, id) => {
      if (!keptCols.has(id)) diffs.push({ table, kind: 'column_deleted', column: name });
    });
    demo.columns.forEach((c, pos) => {
      if (c.id === null || c.id === undefined) {
        diffs.push({ table, kind: 'column_added', column: c.name, position: pos, examples: demo.rows.slice(0, 5).map((r) => r.cells[pos]) });
      } else if (orig.columns[c.id] !== c.name) {
        diffs.push({ table, kind: 'column_renamed', column: orig.columns[c.id], after: c.name });
      }
    });
    const keptRows = demo.rows.filter((r) => r.id !== null && r.id !== undefined);
    const keptIds = new Set(keptRows.map((r) => r.id));
    orig.rows.forEach((row, id) => {
      if (!keptIds.has(id)) diffs.push({ table, kind: 'row_deleted', row: id, values: Object.fromEntries(orig.columns.map((c, i) => [c, row[i]])) });
    });
    demo.rows.forEach((r, pos) => {
      if (r.id === null || r.id === undefined) {
        diffs.push({ table, kind: 'row_added', position: pos, values: Object.fromEntries(demo.columns.map((c, i) => [c.name, r.cells[i]])) });
        return;
      }
      demo.columns.forEach((c, ci) => {
        if (c.id === null || c.id === undefined) return;
        const before = orig.rows[r.id]?.[c.id];
        const after = r.cells[ci];
        if (!same(before, after)) diffs.push({ table, kind: 'cell_changed', row: r.id, column: orig.columns[c.id], before, after });
      });
    });
    const order = keptRows.map((r) => r.id);
    const sorted = [...order].sort((x, y) => x - y);
    if (order.some((v, i) => v !== sorted[i])) diffs.push({ table, kind: 'rows_reordered', order: order.slice(0, 50) });
    const colOrder = demo.columns.filter((c) => c.id !== null && c.id !== undefined).map((c) => c.id);
    const colSorted = [...colOrder].sort((x, y) => x - y);
    if (colOrder.some((v, i) => v !== colSorted[i])) diffs.push({ table, kind: 'columns_reordered', order: colOrder.map((i) => orig.columns[i]) });
  }
  return diffs;
}

/**
 * tool_1 compose. Folds questions and answers into chat_history (returns a new array).
 * answers: [{id, question, answer}]
 */
export function composeAnswers(chatHistory, answers) {
  const history = [...(chatHistory ?? [])];
  for (const a of answers ?? []) {
    history.push({ role: 'assistant', kind: 'question', text: a.question });
    history.push({ role: 'user', kind: 'answer', text: String(a.answer ?? '').trim() || '(no preference)' });
  }
  return history;
}
