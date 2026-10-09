// tool_1: adaptive sampling and assertion alignment component (pure, deterministic functions).

/** All candidate assertions (code + LLM) as uniform records. */
export function allCandidates(session) {
  return [
    ...session.code_assertions.map((a) => ({ ...a, kind: 'code' })),
    ...session.grader_prompts.map((a) => ({ ...a, kind: 'llm' })),
  ];
}

/** Index results rows (code_results_1 ∪ llm_results_1) as assertion_id -> pair_id -> pass. */
export function resultIndex(session) {
  const idx = new Map();
  for (const r of [...session.code_results, ...session.llm_results]) {
    if (!idx.has(r.assertion_id)) idx.set(r.assertion_id, new Map());
    idx.get(r.assertion_id).set(r.pair_id, r.pass);
  }
  return idx;
}

function harmonic(a, b) {
  if (a == null || b == null) return null;
  return a + b === 0 ? 0 : (2 * a * b) / (a + b);
}

/**
 * Coverage = share of human-bad outputs the assertion fails.
 * FFR (false failure rate) = share of human-good outputs the assertion fails.
 * Alignment = harmonic mean of coverage and (1 - FFR).
 * @param {Map<string, boolean|null>} verdicts pair_id -> pass
 * @param {Map<string, 'good'|'bad'>} grades pair_id -> grade
 */
export function alignmentOf(verdicts, grades) {
  let bad = 0, badFail = 0, good = 0, goodFail = 0;
  for (const [pairId, grade] of grades) {
    const pass = verdicts.get(pairId);
    if (pass == null) continue;
    if (grade === 'bad') { bad++; if (!pass) badFail++; }
    else { good++; if (!pass) goodFail++; }
  }
  const coverage = bad ? badFail / bad : null;
  const ffr = good ? goodFail / good : null;
  return { coverage, ffr, alignment: harmonic(coverage, ffr == null ? null : 1 - ffr), n_bad: bad, n_good: good };
}

export function gradeMap(grades) {
  return new Map(grades.map((g) => [g.pair_id, g.grade]));
}

/**
 * Process 6 — [tool_1 evaluate]
 * -> assertion_selectivities_1, output_confidences_1, assertion_alignments_1
 */
export function computeStats(session) {
  const idx = resultIndex(session);
  const grades = gradeMap(session.human_grades);
  const assertion_selectivities = {};
  const assertion_alignments = {};
  for (const a of allCandidates(session)) {
    const v = idx.get(a.id) || new Map();
    const decided = [...v.values()].filter((x) => x != null);
    assertion_selectivities[a.id] = decided.length ? decided.filter(Boolean).length / decided.length : null;
    assertion_alignments[a.id] = alignmentOf(v, grades);
  }
  // Estimated probability that each output is bad: alignment-weighted share of failing assertions.
  const output_confidences = {};
  for (const p of session.pipeline_pairs) {
    let w = 0, s = 0;
    for (const a of allCandidates(session)) {
      const pass = idx.get(a.id)?.get(p.id);
      if (pass == null) continue;
      const weight = assertion_alignments[a.id].alignment ?? 0.5;
      // Assertions that fail almost everything carry little information.
      const sel = assertion_selectivities[a.id] ?? 0.5;
      const informativeness = 0.25 + Math.min(sel, 1 - sel) * 1.5;
      w += weight * informativeness;
      s += weight * informativeness * (pass ? 0 : 1);
    }
    output_confidences[p.id] = w ? s / w : 0.5;
  }
  return { assertion_selectivities, output_confidences, assertion_alignments };
}

/** Process 2 — [tool_1 select]: a random ungraded pair for Grade First. */
export function pickPreliminary(session, rand = Math.random) {
  const graded = new Set(session.preliminary_grades.map((g) => g.pair_id));
  const pool = session.pipeline_pairs.filter((p) => !graded.has(p.id));
  return pool.length ? pool[Math.floor(rand() * pool.length)] : null;
}

/**
 * Process 6 — [tool_1 select]: alternate between the ungraded output most likely bad and the
 * one most likely good, so the developer sees both kinds.
 */
export function pickAdaptive(session, stats, rand = Math.random) {
  const graded = new Set(session.human_grades.map((g) => g.pair_id));
  const pool = session.pipeline_pairs.filter((p) => !graded.has(p.id));
  if (!pool.length) return null;
  const wantBad = session.human_grades.length % 2 === 0;
  const score = (p) => stats.output_confidences[p.id] ?? 0.5;
  const best = wantBad ? Math.max(...pool.map(score)) : Math.min(...pool.map(score));
  const ties = pool.filter((p) => Math.abs(score(p) - best) < 1e-9);
  return ties[Math.floor(rand() * ties.length)];
}

/**
 * Process 7 — [tool_1 select]: for each selected criterion, choose the candidate with the highest
 * alignment whose FFR does not exceed the threshold (if one is given).
 * @returns selected_assertions_1*
 */
export function selectAssertions(session, stats, threshold) {
  const out = [];
  const cands = allCandidates(session);
  for (const c of session.criteria.filter((c) => c.selected)) {
    const mine = cands.filter((a) => a.criterion_id === c.id && stats.assertion_selectivities[a.id] != null);
    if (!mine.length) continue;
    const ok = (a) => threshold == null || (stats.assertion_alignments[a.id].ffr ?? 0) <= threshold + 1e-12;
    const within = mine.filter(ok);
    const pool = within.length ? within : mine;
    const key = (a) => {
      const m = stats.assertion_alignments[a.id];
      return [m.alignment ?? -1, m.coverage ?? -1, -(m.ffr ?? 0)];
    };
    pool.sort((x, y) => {
      const kx = key(x), ky = key(y);
      for (let i = 0; i < kx.length; i++) if (kx[i] !== ky[i]) return ky[i] - kx[i];
      return 0;
    });
    const best = pool[0];
    const m = stats.assertion_alignments[best.id];
    out.push({
      criterion_id: c.id,
      criterion_name: c.name,
      kind: best.kind,
      assertion_id: best.id,
      ...(best.kind === 'code' ? { code: best.code } : { prompt: best.prompt }),
      alignment: m.alignment, coverage: m.coverage, ffr: m.ffr,
      threshold_met: within.length > 0,
    });
  }
  return out;
}

/**
 * Process 8 — [tool_1 evaluate]: per-criterion and aggregate alignment + confusion matrices.
 * Aggregate: an output fails the evaluator set when any selected assertion fails it.
 * @returns {{alignment_metrics, confusion_matrices}}
 */
export function reportCard(session) {
  const idx = resultIndex(session);
  const grades = gradeMap(session.human_grades);
  const confusion_matrices = [];
  const per_criterion = [];
  for (const s of session.selected_assertions) {
    const v = idx.get(s.assertion_id) || new Map();
    const m = { criterion_id: s.criterion_id, criterion_name: s.criterion_name, bad_fail: 0, bad_pass: 0, good_fail: 0, good_pass: 0 };
    for (const [pid, g] of grades) {
      const pass = v.get(pid);
      if (pass == null) continue;
      m[`${g}_${pass ? 'pass' : 'fail'}`]++;
    }
    confusion_matrices.push(m);
    per_criterion.push({ criterion_id: s.criterion_id, criterion_name: s.criterion_name, kind: s.kind, ...alignmentOf(v, grades) });
  }
  const aggVerdicts = new Map();
  for (const p of session.pipeline_pairs) {
    const vs = session.selected_assertions.map((s) => idx.get(s.assertion_id)?.get(p.id)).filter((x) => x != null);
    aggVerdicts.set(p.id, vs.length ? vs.every(Boolean) : null);
  }
  const aggregate = alignmentOf(aggVerdicts, grades);
  return {
    alignment_metrics: { aggregate, per_criterion, n_graded: grades.size, n_bad: [...grades.values()].filter((g) => g === 'bad').length },
    confusion_matrices,
  };
}
