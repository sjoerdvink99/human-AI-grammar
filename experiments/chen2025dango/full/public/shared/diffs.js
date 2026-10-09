// tool_1 = table edit event logger and chat history manager.
//   extractDiffs  : (tables_1 + demo_tables_1) → table_diffs_1   (process 1, tool_1 extract)
//   composeHistory: chat_history_1 + answers_1 → chat_history_1   (process 2, tool_1 compose)

/**
 * Compact the logged edit events of a demonstration into self-contained diff records.
 * Each diff names its table and carries enough context (row values from the original
 * table, column names) to be understood without the demo tables.
 * @param {{name:string, columns:string[], rows:any[][]}[]} tables original tables (unchanged)
 * @param {{name:string, columns:string[], rows:any[][]}[]} demoTables edited copies
 * @param {object[]} events logged grid events, in order
 */
export function extractDiffs(tables, demoTables, events) {
  const out = [];
  for (const ev of events || []) {
    const prev = out[out.length - 1];
    // merge repeated edits of the same cell
    if (ev.kind === 'cell_edit' && prev && prev.kind === 'cell_edit' && prev.table === ev.table && prev.row === ev.row && prev.column === ev.column) {
      prev.new_value = ev.new_value;
      if (sameValue(prev.old_value, prev.new_value)) out.pop();
      continue;
    }
    // typing values into a freshly inserted row: fold into the insertion
    if (ev.kind === 'cell_edit') {
      const ins = [...out].reverse().find((d) => d.kind === 'row_insert' && d.table === ev.table && d.position === ev.row);
      if (ins && out.slice(out.indexOf(ins) + 1).every((d) => d.table !== ev.table || d.kind === 'cell_edit')) {
        ins.values[ev.column] = ev.new_value;
        continue;
      }
    }
    if (ev.kind === 'cell_edit' && sameValue(ev.old_value, ev.new_value)) continue;
    out.push(structuredClone(ev));
  }
  // attach row context so each diff is self-contained
  const demoByName = new Map((demoTables || []).map((t) => [t.name, t]));
  const origByName = new Map((tables || []).map((t) => [t.name, t]));
  return out.map((d) => {
    const rec = { ...d };
    delete rec.at;
    if (d.kind === 'cell_edit' && rec.row_context === undefined) {
      const demo = demoByName.get(d.table);
      if (demo) rec.row_context = Object.fromEntries(demo.columns.map((c, i) => [c, demo.rows[d.row]?.[i] ?? null]));
    }
    if (!origByName.has(d.table) && !d.kind.startsWith('table_')) rec.note = 'table not present in originals';
    return rec;
  });
}

function sameValue(a, b) {
  return (a ?? '') === (b ?? '') || String(a ?? '') === String(b ?? '');
}

/**
 * Append clarification answers to the chat history.
 * @param {{role:string, text:string}[]} history
 * @param {{question:string, answer:string, custom?:boolean}[]} answers
 */
export function composeHistory(history, answers) {
  const next = [...(history || [])];
  for (const a of answers || []) {
    next.push({ role: 'assistant', kind: 'question', text: a.question });
    next.push({ role: 'user', kind: 'answer', text: a.answer, custom: !!a.custom });
  }
  return next;
}

/** Describe a diff in one short line for display. */
export function describeDiff(d) {
  const t = d.table;
  switch (d.kind) {
    case 'cell_edit': return `${t}: row ${d.row + 1}, "${d.column}" ${fmt(d.old_value)} → ${fmt(d.new_value)}`;
    case 'row_insert': return `${t}: inserted row ${d.position + 1} ${JSON.stringify(d.values)}`;
    case 'row_delete': return `${t}: deleted row ${d.position + 1} ${JSON.stringify(d.values)}`;
    case 'row_move': return `${t}: moved row ${d.from + 1} → ${d.to + 1}`;
    case 'column_insert': return `${t}: inserted column "${d.column}" at ${d.position + 1}`;
    case 'column_delete': return `${t}: deleted column "${d.column}"`;
    case 'column_move': return `${t}: moved column "${d.column}" ${d.from + 1} → ${d.to + 1}`;
    case 'column_rename': return `${t}: renamed column "${d.old_name}" → "${d.new_name}"`;
    case 'sort': return `${t}: sorted by "${d.column}" ${d.descending ? 'descending' : 'ascending'}`;
    default: return `${t}: ${d.kind}`;
  }
}
const fmt = (v) => (v === null || v === undefined || v === '' ? '∅' : JSON.stringify(v));
