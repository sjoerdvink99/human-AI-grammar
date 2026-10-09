// Deterministic tool operations (tool_1, tool_2, tool_3 in the design).
import vm from 'node:vm';

const EXEC_TIMEOUT_MS = 200;

// ---------- tool_1 select (P2): r1 + r2* + r3* -> r5 ----------
/** Next output to grade: first ungraded output in dataset order. */
export function selectOutputToGrade(outputs, grades, skip = []) {
  const graded = new Set(grades.map((g) => g.outputId));
  const skipped = new Set(skip);
  return outputs.find((o) => !graded.has(o.id) && !skipped.has(o.id))
    || outputs.find((o) => !graded.has(o.id))
    || null;
}

// ---------- tool_2 select (P4, P5): r4_2* -> r6* / r9* ----------
export function selectCriteriaByImplementation(criteria, implementation) {
  return criteria.filter((c) => c.implementation === implementation);
}

// ---------- tool_2 execute (P4): r7* + r2* -> r8 ----------
export function compileAssertion(code) {
  if (typeof code !== 'string' || !code.trim()) throw new Error('Empty assertion code');
  if (/\b(require|import|process|globalThis|Function|constructor|eval)\b/.test(code)) throw new Error('Assertion uses a forbidden identifier');
  const context = vm.createContext(Object.create(null));
  new vm.Script(`${code}\n;this.__fn = typeof assertion === 'function' ? assertion : undefined;`).runInContext(context, { timeout: EXEC_TIMEOUT_MS });
  if (typeof context.__fn !== 'function') throw new Error('Code does not define function assertion(input, output)');
  const call = new vm.Script('__result = !!__fn(__input, __output);');
  return (input, output) => {
    context.__input = input;
    context.__output = output;
    call.runInContext(context, { timeout: EXEC_TIMEOUT_MS });
    return context.__result;
  };
}

/** Run one candidate assertion on every output; returns { outputId: {pass, error?} }. */
export function executeAssertion(code, outputs) {
  const row = {};
  let fn;
  try { fn = compileAssertion(code); } catch (e) {
    for (const o of outputs) row[o.id] = { pass: null, error: e.message };
    return row;
  }
  for (const o of outputs) {
    try { row[o.id] = { pass: fn(o.input, o.output) }; } catch (e) { row[o.id] = { pass: null, error: String(e.message || e) }; }
  }
  return row;
}

// ---------- tool_1 evaluate (P6): r2* + r3* + r8 + r11 -> r12* + r13 + r14 + r15 ----------
/** r12: per-output join of the human grade with every candidate's verdict. */
export function buildAlignmentRecords(outputs, grades, results) {
  const gradeBy = new Map(grades.map((g) => [g.outputId, g.grade]));
  return outputs.map((o) => {
    const verdicts = {};
    for (const [cid, row] of Object.entries(results)) verdicts[cid] = row[o.id]?.pass ?? null;
    return { outputId: o.id, grade: gradeBy.get(o.id) || null, verdicts };
  });
}

/** Metrics for one candidate (or a set) given verdicts on graded outputs. */
export function metrics(pairs) {
  // pairs: [{grade:'good'|'bad', pass:boolean}]
  const bad = pairs.filter((p) => p.grade === 'bad' && p.pass !== null);
  const good = pairs.filter((p) => p.grade === 'good' && p.pass !== null);
  const coverage = bad.length ? bad.filter((p) => !p.pass).length / bad.length : null;
  const ffr = good.length ? good.filter((p) => !p.pass).length / good.length : null;
  let alignment = null;
  if (coverage !== null && ffr !== null) {
    const a = coverage; const b = 1 - ffr;
    alignment = a + b === 0 ? 0 : (2 * a * b) / (a + b);
  } else if (coverage !== null) alignment = coverage;
  else if (ffr !== null) alignment = 1 - ffr;
  return { coverage, ffr, alignment, nBad: bad.length, nGood: good.length };
}

export function evaluateAlignment(outputs, grades, results) {
  const records = buildAlignmentRecords(outputs, grades, results); // r12
  const coverage = {}; const ffr = {}; const alignment = {}; // r13, r14, r15
  for (const cid of Object.keys(results)) {
    const m = metrics(records.filter((r) => r.grade).map((r) => ({ grade: r.grade, pass: r.verdicts[cid] })));
    coverage[cid] = m.coverage; ffr[cid] = m.ffr; alignment[cid] = m.alignment;
  }
  return { records, coverage, ffr, alignment };
}

// ---------- tool_1 select (P6): -> r16 ----------
/** Ungraded output on which candidates disagree most (fraction failing closest to 0.5). */
export function selectMostInformativeOutput(records, skip = []) {
  const skipped = new Set(skip);
  let best = null; let bestScore = -1;
  for (const r of records) {
    if (r.grade || skipped.has(r.outputId)) continue;
    const v = Object.values(r.verdicts).filter((x) => x !== null);
    const failFrac = v.length ? v.filter((x) => !x).length / v.length : 0;
    const score = v.length ? 1 - Math.abs(0.5 - failFrac) * 2 : 0;
    if (score > bestScore) { best = r.outputId; bestScore = score; }
  }
  return best;
}

// ---------- tool_1 select (P7): r4_2* + r7* + r10* + r15 + r8 + r11 + r12* + r17 -> r18* ----------
export function selectAssertions(criteria, candidates, evalState, threshold) {
  const selected = [];
  const unmet = [];
  for (const c of criteria) {
    const pool = candidates.filter((k) => k.criterionId === c.id);
    if (!pool.length) continue;
    const ok = pool.filter((k) => (evalState.ffr[k.id] ?? 0) <= threshold);
    if (!ok.length) { unmet.push(c.id); continue; }
    ok.sort((a, b) => (evalState.alignment[b.id] ?? -1) - (evalState.alignment[a.id] ?? -1)
      || (evalState.coverage[b.id] ?? -1) - (evalState.coverage[a.id] ?? -1));
    selected.push({ candidateId: ok[0].id, criterionId: c.id });
  }
  return { selected, unmet };
}

// ---------- tool_1 evaluate (P8): r18* + r12* + r8 + r11 -> r19 + r20* ----------
export function evaluateSelected(selected, records, criteria) {
  const graded = records.filter((r) => r.grade);
  const setPairs = graded.map((r) => {
    const vs = selected.map((s) => r.verdicts[s.candidateId]).filter((x) => x !== null && x !== undefined);
    return { grade: r.grade, pass: vs.length ? vs.every(Boolean) : null };
  });
  const card = { ...metrics(setPairs), nGraded: graded.length, nSelected: selected.length }; // r19
  const tables = selected.map((s) => { // r20*
    const t = { criterionId: s.criterionId, candidateId: s.candidateId, name: criteria.find((c) => c.id === s.criterionId)?.name || s.criterionId, tp: 0, fp: 0, fn: 0, tn: 0 };
    for (const r of graded) {
      const p = r.verdicts[s.candidateId];
      if (p === null || p === undefined) continue;
      if (r.grade === 'bad') (p ? t.fn++ : t.tp++); else (p ? t.tn++ : t.fp++);
    }
    return t;
  });
  return { card, tables };
}

// ---------- tool_3 translate (P8): r20* -> r21 (SVG chart) ----------
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export function translateToChart(tables, card) {
  const rows = [...tables.map((t) => {
    const cov = t.tp + t.fn ? t.tp / (t.tp + t.fn) : 0;
    const ffr = t.fp + t.tn ? t.fp / (t.fp + t.tn) : 0;
    return { name: t.name, cov, ffr };
  }), { name: 'All selected', cov: card.coverage ?? 0, ffr: card.ffr ?? 0, total: true }];
  const rowH = 34; const labelW = 170; const barW = 300; const top = 28;
  const h = top + rows.length * rowH + 10;
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${labelW + barW + 70} ${h}" role="img" aria-label="Coverage and false failure rate per criterion" font-family="system-ui, sans-serif" font-size="12">`;
  svg += `<rect x="${labelW}" y="6" width="10" height="10" fill="#2f6fde"/><text x="${labelW + 14}" y="15">coverage (bad outputs caught)</text>`;
  svg += `<rect x="${labelW + 200}" y="6" width="10" height="10" fill="#d9534f"/><text x="${labelW + 214}" y="15">false failure rate</text>`;
  rows.forEach((r, i) => {
    const y = top + i * rowH;
    svg += `<text x="${labelW - 8}" y="${y + 17}" text-anchor="end"${r.total ? ' font-weight="600"' : ''}>${esc(r.name.length > 24 ? `${r.name.slice(0, 23)}…` : r.name)}</text>`;
    svg += `<rect x="${labelW}" y="${y + 3}" width="${barW}" height="12" fill="#eef1f5"/><rect x="${labelW}" y="${y + 3}" width="${(r.cov * barW).toFixed(1)}" height="12" fill="#2f6fde"/>`;
    svg += `<rect x="${labelW}" y="${y + 17}" width="${barW}" height="12" fill="#eef1f5"/><rect x="${labelW}" y="${y + 17}" width="${(r.ffr * barW).toFixed(1)}" height="12" fill="#d9534f"/>`;
    svg += `<text x="${labelW + barW + 6}" y="${y + 13}">${Math.round(r.cov * 100)}%</text><text x="${labelW + barW + 6}" y="${y + 27}">${Math.round(r.ffr * 100)}%</text>`;
  });
  return `${svg}</svg>`;
}

// ---------- tool_3 execute (P9): r18* + r2* + r22 -> r23 ----------
/**
 * Execute the selected implementations on every output. Code assertions run in the
 * sandbox; judge verdicts already computed for the same (candidate, output) pair are
 * reused, and missing ones are requested through `runJudge`.
 */
export async function executeSelected(selected, candidates, outputs, cachedResults, runJudge) {
  const table = {};
  for (const s of selected) {
    const cand = candidates.find((c) => c.id === s.candidateId);
    if (!cand) continue;
    if (cand.kind === 'code') {
      table[cand.id] = executeAssertion(cand.code, outputs);
    } else {
      const cached = cachedResults[cand.id] || {};
      const missing = outputs.filter((o) => cached[o.id]?.pass === undefined || cached[o.id]?.pass === null);
      const fresh = missing.length ? await runJudge(cand.prompt, missing) : {};
      table[cand.id] = {};
      for (const o of outputs) table[cand.id][o.id] = fresh[o.id] || cached[o.id];
    }
  }
  return table;
}

// ---------- tool_3 compose (P9): r2* + r23 -> r24 ----------
export function composeResults({ outputs, grades, selected, criteria, runResults, scope }) {
  const gradeBy = new Map(grades.map((g) => [g.outputId, g.grade]));
  const columns = selected.map((s) => ({ candidateId: s.candidateId, criterionId: s.criterionId, name: criteria.find((c) => c.id === s.criterionId)?.name || s.criterionId }));
  let rows = outputs.map((o) => {
    const cells = columns.map((c) => runResults[c.candidateId]?.[o.id]?.pass ?? null);
    const known = cells.filter((x) => x !== null);
    const verdict = known.length === 0 ? null : known.every(Boolean);
    return { outputId: o.id, input: o.input, output: o.output, humanGrade: gradeBy.get(o.id) || null, cells, verdict };
  });
  if (scope === 'failing') rows = rows.filter((r) => r.verdict === false);
  if (scope === 'passing') rows = rows.filter((r) => r.verdict === true);
  return { columns, rows, scope };
}

export function resultsToCsv(table) {
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const head = ['output_id', 'input', 'output', 'human_grade', ...table.columns.map((c) => c.name), 'overall'];
  const lines = [head.map(q).join(',')];
  for (const r of table.rows) {
    lines.push([r.outputId, typeof r.input === 'string' ? r.input : JSON.stringify(r.input), r.output, r.humanGrade,
      ...r.cells.map((c) => (c === null ? '' : c ? 'pass' : 'fail')), r.verdict === null ? '' : r.verdict ? 'pass' : 'fail'].map(q).join(','));
  }
  return lines.join('\n');
}

// ---------- data import (process start) ----------
export function parseOutputs(text) {
  const t = text.trim();
  let items;
  if (t.startsWith('[') || t.startsWith('{')) {
    const data = JSON.parse(t);
    items = Array.isArray(data) ? data : data.outputs;
    if (!Array.isArray(items)) throw new Error('JSON must be an array or {outputs: [...]}');
  } else {
    items = parseCsv(t);
  }
  return items.map((it, i) => {
    if (typeof it === 'string') return { id: `o${i + 1}`, input: '', output: it };
    const output = it.output ?? it.response ?? it.completion;
    if (typeof output !== 'string') throw new Error(`Item ${i + 1} has no "output" text`);
    return { id: String(it.id ?? `o${i + 1}`), input: it.input ?? '', output };
  });
}

export function parseCsv(text) {
  const rows = []; let row = []; let cell = ''; let inQ = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQ) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') inQ = false; else cell += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === ',') { row.push(cell); cell = ''; } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [head, ...body] = rows.filter((r) => r.some((c) => c.trim()));
  if (!head) return [];
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), r[i] ?? ''])));
}
