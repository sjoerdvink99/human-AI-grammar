// Deterministic tool steps (tool_1, tool_2 in the design). No model calls here.

export const uid = (p = 'id') => `${p}_${Math.random().toString(36).slice(2, 9)}`;
export const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

// ---------- parsing (tool) ----------
export function parseCsv(text) {
  const rows = []; let row = []; let field = ''; let q = false;
  const s = String(text).replace(/\r\n?/g, '\n');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { field += '"'; i++; } else q = false; }
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((f) => f.trim() !== ''));
}

/** dataset_inputs: parse CSV (column "input"/"text" or first), JSONL, JSON array, or one item per line. */
export function parseDataset(text, format = 'auto') {
  const t = String(text || '').trim();
  if (!t) return [];
  let items;
  if (format === 'json' || (format === 'auto' && t.startsWith('['))) {
    items = JSON.parse(t).map((x) => (typeof x === 'string' ? x : x.input ?? x.text ?? JSON.stringify(x)));
  } else if (format === 'jsonl' || (format === 'auto' && t.startsWith('{'))) {
    items = t.split('\n').filter(Boolean).map((l) => { const x = JSON.parse(l); return x.input ?? x.text ?? l; });
  } else if (format === 'csv' || (format === 'auto' && /^[^\n]*,/.test(t) && /^"?(input|text)"?\s*(,|$)/i.test(t))) {
    const rows = parseCsv(t);
    const header = rows[0].map((h) => h.trim().toLowerCase());
    let col = header.indexOf('input'); if (col < 0) col = header.indexOf('text'); if (col < 0) col = 0;
    items = rows.slice(1).map((r) => r[col] ?? '');
  } else if (/\n\s*\n/.test(t)) {
    items = t.split(/\n\s*\n/);
  } else items = t.split('\n');
  return items.map((s) => String(s).trim()).filter(Boolean).map((text, i) => ({ id: `in_${i + 1}`, text }));
}

/** uploaded_inputs + uploaded_outputs: CSV with column "input" and one column per system output. */
export function parseUpload(text) {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new Error('CSV needs a header row and at least one data row');
  const header = rows[0].map((h) => h.trim());
  let inCol = header.findIndex((h) => /^(input|text)$/i.test(h)); if (inCol < 0) inCol = 0;
  const systems = header.map((name, i) => ({ id: `sys_${i}`, name, col: i })).filter((s) => s.col !== inCol);
  if (systems.length < 1) throw new Error('CSV needs at least one output column besides the input column');
  const inputs = []; const outputs = [];
  rows.slice(1).forEach((r, i) => {
    const id = `up_${i + 1}`;
    inputs.push({ id, text: (r[inCol] || '').trim() });
    for (const s of systems) outputs.push({ templateId: s.id, inputId: id, trial: 0, text: (r[s.col] || '').trim() });
  });
  return { systems: systems.map(({ id, name }) => ({ id, name, text: '(uploaded outputs)' })), inputs, outputs };
}

// ---------- compose (tool_1 compose) ----------
export function fillTemplate(template, input, task) {
  let t = template.text || '';
  const hasInput = t.includes('{{input}}');
  t = t.split('{{input}}').join(input.text).split('{{task}}').join(task || '');
  if (!hasInput) t += `\n\nInput:\n${input.text}`;
  return t;
}

/** generation_prompts: one per template x input (x trial). */
export function composeGenerationPrompts({ templates, inputs, task, trials = 1 }) {
  const out = [];
  for (let trial = 0; trial < trials; trial++)
    for (const input of inputs)
      for (const template of templates)
        out.push({ templateId: template.id, inputId: input.id, trial, prompt: fillTemplate(template, input, task) });
  return out;
}

export const EVALUATOR_SYSTEM = `You are a careful, impartial evaluator of AI-generated outputs.
You judge several candidate outputs produced for the same input, against user-defined criteria.
Judge each criterion independently. Do not let output length or order bias you.
Quote evidence verbatim (exact substrings of the outputs) to justify your scores.`;

/** Deterministic shuffle so outputs are shown in different orders across trials (position-bias control). */
export function orderFor(ids, seed) {
  const a = [...ids]; let s = 0;
  for (const ch of String(seed)) s = (s * 31 + ch.charCodeAt(0)) >>> 0;
  for (let i = a.length - 1; i > 0; i--) { s = (s * 1103515245 + 12345) >>> 0; const j = s % (i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/**
 * evaluation_prompts: one per input x trial, containing the task, the input, every template's output
 * (anonymised as A, B, ...), and every criterion.
 */
export function composeEvaluationPrompts({ task, inputs, outputs, criteria, templateIds, scale = 5, trials = 1, shuffle = true }) {
  const prompts = [];
  for (let trial = 0; trial < trials; trial++) {
    for (const input of inputs) {
      const order = shuffle ? orderFor(templateIds, `${input.id}:${trial}`) : templateIds;
      const labelMap = {}; // label -> templateId
      const blocks = order.map((tid, i) => {
        const o = outputs.find((x) => x.inputId === input.id && x.templateId === tid && (x.trial ?? 0) === 0)
          || outputs.find((x) => x.inputId === input.id && x.templateId === tid);
        labelMap[LETTERS[i]] = tid;
        return `### Output ${LETTERS[i]}\n${o ? o.text : '(missing)'}`;
      });
      const crit = criteria.map((c) => `- [${c.id}] ${c.name}: ${c.description}`).join('\n');
      const prompt = `## Task the outputs were produced for\n${task || '(not specified)'}\n\n## Input\n${input.text}\n\n## Candidate outputs\n${blocks.join('\n\n')}\n\n## Criteria\n${crit}\n\nFor EVERY criterion (use its id in brackets as criterion_id) and EVERY output label (${order.map((_, i) => LETTERS[i]).join(', ')}), give an integer score from 1 (poor) to ${scale} (excellent) and up to 3 short evidence quotes copied verbatim from that output. Write a brief explanation per criterion comparing the outputs; always refer to an output as "Output A", "Output B", etc. (never just the bare letter).`;
      prompts.push({ inputId: input.id, trial, labelMap, criterionIds: criteria.map((c) => c.id), criterionNames: criteria.map((c) => c.name), prompt, system: EVALUATOR_SYSTEM });
    }
  }
  return prompts;
}

export function evaluationSchema(scale = 5) {
  return {
    type: 'object', title: 'evaluation',
    properties: {
      criteria: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            criterion_id: { type: 'string' },
            explanation: { type: 'string' },
            ratings: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  output: { type: 'string' },
                  score: { type: 'integer', minimum: 1, maximum: scale },
                  evidence: { type: 'array', items: { type: 'string' } },
                },
                required: ['output', 'score', 'evidence'],
              },
            },
          },
          required: ['criterion_id', 'explanation', 'ratings'],
        },
      },
    },
    required: ['criteria'],
  };
}

/**
 * Validate and normalise a raw evaluator response into evaluations records.
 * Enforces: every criterion present, scores clamped to 1..scale, evidence must be verbatim substrings.
 */
export function parseEvaluation(raw, evalPrompt, outputs, scale = 5) {
  const list = Array.isArray(raw?.criteria) ? raw.criteria : [];
  const result = [];
  const norm = (x) => String(x ?? '').replace(/[[\]\s]/g, '').toLowerCase();
  for (const [ci, cid] of evalPrompt.criterionIds.entries()) {
    const name = evalPrompt.criterionNames?.[ci];
    const item = list.find((c) => norm(c.criterion_id) === norm(cid))
      || (name && list.find((c) => norm(c.criterion_id) === norm(name) || norm(c.criterion_id).startsWith(norm(cid))))
      || (list.length === evalPrompt.criterionIds.length ? list[ci] : null);
    if (!item) throw new Error(`evaluator omitted criterion ${cid}`);
    const scores = {}; const evidence = {};
    for (const [label, tid] of Object.entries(evalPrompt.labelMap)) {
      const r = (item.ratings || []).find((x) => String(x.output).replace(/output\s*/i, '').trim().toUpperCase() === label);
      if (!r) throw new Error(`evaluator omitted output ${label} for ${cid}`);
      scores[tid] = Math.max(1, Math.min(scale, Math.round(Number(r.score) || 1)));
      const text = outputs.find((o) => o.inputId === evalPrompt.inputId && o.templateId === tid)?.text || '';
      evidence[tid] = (r.evidence || []).map((q) => String(q).trim().replace(/^["“]|["”]$/g, '')).filter((q) => q && text.includes(q));
    }
    // Replace anonymous labels with template ids in the explanation is not possible reliably; keep a label legend.
    result.push({ inputId: evalPrompt.inputId, criterionId: cid, trial: evalPrompt.trial, scores, evidence, explanation: String(item.explanation || ''), labelMap: evalPrompt.labelMap });
  }
  return result;
}

// ---------- evaluate (tool_1 evaluate) ----------
export function winnerOf(scores) {
  const entries = Object.entries(scores);
  if (!entries.length) return 'tie';
  const max = Math.max(...entries.map(([, v]) => v));
  const top = entries.filter(([, v]) => v === max);
  return top.length === 1 ? top[0][0] : 'tie';
}

function meanScores(evs) {
  const acc = {};
  for (const e of evs) for (const [t, v] of Object.entries(e.scores)) (acc[t] ||= []).push(v);
  return Object.fromEntries(Object.entries(acc).map(([t, v]) => [t, v.reduce((a, b) => a + b, 0) / v.length]));
}

/** comparisons + performance_overview from evaluations (trials averaged). */
export function compare({ evaluations, criteria, templateIds }) {
  const comparisons = [];
  const keys = new Map();
  for (const e of evaluations) {
    const k = `${e.inputId}|${e.criterionId}`;
    if (!keys.has(k)) keys.set(k, []);
    keys.get(k).push(e);
  }
  for (const [k, evs] of keys) {
    const [inputId, criterionId] = k.split('|');
    const scores = meanScores(evs);
    const sorted = Object.values(scores).sort((a, b) => b - a);
    comparisons.push({ inputId, criterionId, scores, winner: winnerOf(scores), margin: sorted.length > 1 ? sorted[0] - sorted[1] : 0 });
  }
  const performance = [];
  for (const c of criteria) {
    const cs = comparisons.filter((x) => x.criterionId === c.id);
    for (const t of templateIds) {
      const vals = cs.map((x) => x.scores[t]).filter((v) => v != null);
      performance.push({
        criterionId: c.id, templateId: t,
        wins: cs.filter((x) => x.winner === t).length,
        ties: cs.filter((x) => x.winner === 'tie').length,
        losses: cs.filter((x) => x.winner !== t && x.winner !== 'tie').length,
        total: cs.length,
        avg: vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null,
      });
    }
  }
  return { comparisons, performance };
}

/** test_retest_reliability: per criterion, share of inputs whose winner is identical across all trials. */
export function testRetest({ evaluations, criteria }) {
  return criteria.map((c) => {
    const byInput = {};
    for (const e of evaluations.filter((x) => x.criterionId === c.id)) (byInput[e.inputId] ||= []).push(winnerOf(e.scores));
    const groups = Object.values(byInput).filter((w) => w.length > 1);
    const consistent = groups.filter((w) => w.every((x) => x === w[0])).length;
    return { criterionId: c.id, consistent, total: groups.length, reliability: groups.length ? consistent / groups.length : null };
  });
}

export function cohenKappa(pairs) {
  if (!pairs.length) return null;
  const cats = [...new Set(pairs.flat())];
  const n = pairs.length;
  const po = pairs.filter(([a, b]) => a === b).length / n;
  let pe = 0;
  for (const c of cats) pe += (pairs.filter(([a]) => a === c).length / n) * (pairs.filter(([, b]) => b === c).length / n);
  return pe === 1 ? 1 : (po - pe) / (1 - pe);
}

/** inter_rater_comparisons + inter_rater_reliability between primary (trial 0) and alternative evaluations. */
export function interRater({ evaluations, alternative, criteria }) {
  const comparisons = [];
  for (const a of alternative) {
    const p = evaluations.find((e) => e.inputId === a.inputId && e.criterionId === a.criterionId && (e.trial ?? 0) === (a.trial ?? 0));
    if (!p) continue;
    const pw = winnerOf(p.scores), aw = winnerOf(a.scores);
    comparisons.push({ inputId: a.inputId, criterionId: a.criterionId, primaryWinner: pw, altWinner: aw, agree: pw === aw });
  }
  const reliability = criteria.map((c) => {
    const cs = comparisons.filter((x) => x.criterionId === c.id);
    return { criterionId: c.id, agree: cs.filter((x) => x.agree).length, total: cs.length,
      agreement: cs.length ? cs.filter((x) => x.agree).length / cs.length : null,
      kappa: cohenKappa(cs.map((x) => [x.primaryWinner, x.altWinner])) };
  });
  return { comparisons, reliability };
}

/** validation_accuracy: per criterion, share of samples where the model's winner matches the human label. */
export function validationAccuracy({ evaluations, judgments, criteria }) {
  const rows = judgments.map((j) => {
    const e = evaluations.find((x) => x.inputId === j.inputId && x.criterionId === j.criterionId);
    return { ...j, modelWinner: e ? winnerOf(e.scores) : null, match: e ? winnerOf(e.scores) === j.label : false };
  });
  const perCriterion = criteria.map((c) => {
    const rs = rows.filter((r) => r.criterionId === c.id);
    return { criterionId: c.id, correct: rs.filter((r) => r.match).length, total: rs.length, accuracy: rs.length ? rs.filter((r) => r.match).length / rs.length : null };
  }).filter((x) => x.total > 0);
  const all = rows.length ? rows.filter((r) => r.match).length / rows.length : null;
  return { rows, perCriterion, overall: all };
}

// ---------- clustering (tool_2 assign) & sampling (tool_1 select) ----------
function dist2(a, b) { let s = 0; for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2; return s; }

/** k-means++ with a seeded RNG; returns a cluster index per vector. */
export function kmeans(vectors, k, iters = 50, seed = 7) {
  const n = vectors.length;
  if (!n) return [];
  k = Math.max(1, Math.min(k, n));
  let s = seed; const rnd = () => ((s = (s * 1103515245 + 12345) >>> 0) / 2 ** 32);
  const cents = [vectors[Math.floor(rnd() * n)].slice()];
  while (cents.length < k) {
    const d = vectors.map((v) => Math.min(...cents.map((c) => dist2(v, c))));
    const tot = d.reduce((a, b) => a + b, 0);
    let r = rnd() * tot, idx = 0;
    while (idx < n - 1 && r > d[idx]) { r -= d[idx]; idx++; }
    cents.push(vectors[idx].slice());
  }
  let assign = new Array(n).fill(0);
  for (let it = 0; it < iters; it++) {
    const next = vectors.map((v) => { let best = 0, bd = Infinity; cents.forEach((c, j) => { const dd = dist2(v, c); if (dd < bd) { bd = dd; best = j; } }); return best; });
    const changed = next.some((x, i) => x !== assign[i]);
    assign = next;
    for (let j = 0; j < k; j++) {
      const mem = vectors.filter((_, i) => assign[i] === j);
      if (mem.length) cents[j] = mem[0].map((_, d) => mem.reduce((a, m) => a + m[d], 0) / mem.length);
    }
    if (!changed && it > 0) break;
  }
  return assign;
}

/** Sample up to `perCluster` inputs from each cluster (deterministic with seed). */
export function sampleByClusters(inputs, clusters, perCluster = 1, seed = 1) {
  const groups = {};
  for (const inp of inputs) (groups[clusters[inp.id] ?? 0] ||= []).push(inp);
  const out = [];
  for (const key of Object.keys(groups).sort((a, b) => a - b)) out.push(...orderFor(groups[key], `${seed}:${key}`).slice(0, perCluster));
  return out;
}

// ---------- history (P14) ----------
/** evaluation_sessions: compose one record per run from its templates, criteria and comparisons. */
export function composeSessions(runs) {
  return runs.map((r) => ({
    id: r.id, kind: r.kind || 'run', createdAt: r.createdAt,
    templates: r.templates, criteria: r.criteria,
    winRates: r.templates.map((t) => {
      const cs = (r.comparisons || []);
      return { templateId: t.id, name: t.name, winRate: cs.length ? cs.filter((c) => c.winner === t.id).length / cs.length : 0 };
    }),
    nInputs: (r.inputs || []).length,
  }));
}

/** historical_definition: extract the selected template or criterion from a session. */
export function extractDefinition(session, item) {
  const list = item.type === 'template' ? session.templates : session.criteria;
  const def = list.find((x) => x.id === item.id);
  if (!def) throw new Error('item not found in session');
  return { type: item.type, definition: { ...def } };
}

/** P12 / P13 filters: return filtered sample records. */
export function filterSamples({ inputs, outputs, evaluations, comparisons, filter }) {
  const hits = comparisons.filter((c) => (!filter.criterionId || c.criterionId === filter.criterionId)
    && (filter.winner == null || c.winner === filter.winner)
    && (filter.agree == null || c.agree === filter.agree));
  return hits.map((c) => ({
    input: inputs.find((i) => i.id === c.inputId),
    outputs: outputs.filter((o) => o.inputId === c.inputId && (o.trial ?? 0) === 0),
    criterionId: c.criterionId,
    comparison: c,
    evaluations: evaluations.filter((e) => e.inputId === c.inputId && e.criterionId === c.criterionId),
  }));
}
