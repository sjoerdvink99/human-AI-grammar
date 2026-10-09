// [tool_1 evaluate] and [tool_1 select] steps of processes 2, 6, 7, and 8.
// Grade convention: human 'bad' = the output should fail; assertion pass=false = assertion fails it.

export function resultsByAssertion(rows) {
  const m = new Map();
  for (const r of rows) {
    if (!m.has(r.assertionId)) m.set(r.assertionId, new Map());
    m.get(r.assertionId).set(r.pairId, r.pass);
  }
  return m;
}

export function confusion(passByPair, grades) {
  // tp: assertion fails a bad output; fp: assertion fails a good output (false failure)
  // fn: assertion passes a bad output; tn: assertion passes a good output
  const c = { tp: 0, fp: 0, fn: 0, tn: 0 };
  for (const [pairId, g] of Object.entries(grades)) {
    if (!passByPair.has(pairId)) continue;
    const fails = !passByPair.get(pairId);
    if (g.grade === 'bad') fails ? c.tp++ : c.fn++;
    else if (g.grade === 'good') fails ? c.fp++ : c.tn++;
  }
  return c;
}

export function alignmentFromConfusion(c) {
  const bad = c.tp + c.fn, good = c.fp + c.tn;
  const coverage = bad ? c.tp / bad : null;            // share of bad outputs it catches
  const ffr = good ? c.fp / good : null;               // share of good outputs it wrongly fails
  let alignment = null;
  if (coverage != null && ffr != null) {
    const a = coverage, b = 1 - ffr;
    alignment = a + b ? (2 * a * b) / (a + b) : 0;     // harmonic mean of coverage and (1 - ffr)
  } else if (coverage != null) alignment = coverage;
  else if (ffr != null) alignment = 1 - ffr;
  return { coverage, ffr, alignment, graded: bad + good };
}

// Process 6, [tool_1 evaluate]: preliminary_grades → human_grades, plus three numeric evaluations.
export function tool1_evaluate({ pipeline_pairs, preliminary_grades, human_grades, code_results, llm_results }) {
  const grades = { ...preliminary_grades, ...human_grades };
  const rows = [...code_results, ...llm_results];
  const byA = resultsByAssertion(rows);

  const assertion_selectivities = {};
  const assertion_alignments = {};
  for (const [aid, passByPair] of byA) {
    const vals = [...passByPair.values()];
    assertion_selectivities[aid] = vals.length ? vals.filter(Boolean).length / vals.length : null;
    const c = confusion(passByPair, grades);
    assertion_alignments[aid] = { ...alignmentFromConfusion(c), ...c };
  }

  // output confidence: estimated probability the output is bad = share of assertions failing it,
  // each assertion weighted by its alignment (unaligned assertions weigh 0.5).
  const output_confidences = {};
  for (const p of pipeline_pairs) {
    let w = 0, s = 0;
    for (const [aid, passByPair] of byA) {
      if (!passByPair.has(p.id)) continue;
      const weight = assertion_alignments[aid].alignment ?? 0.5;
      w += weight; s += weight * (passByPair.get(p.id) ? 0 : 1);
    }
    output_confidences[p.id] = w ? s / w : null;
  }
  return { human_grades: grades, assertion_selectivities, output_confidences, assertion_alignments };
}

// Process 6, [tool_1 select]: next ungraded pair to grade. Alternates between the output most
// likely bad and the one most likely good, so the human sees both failures and passes.
export function tool1_selectSampledPair({ pipeline_pairs, human_grades, output_confidences }) {
  const ungraded = pipeline_pairs.filter(p => !human_grades[p.id]);
  if (!ungraded.length) return null;
  const nGraded = Object.keys(human_grades).length;
  const score = p => output_confidences[p.id] ?? 0.5;
  const sorted = [...ungraded].sort((a, b) => score(b) - score(a));
  return nGraded % 2 === 0 ? sorted[0] : sorted[sorted.length - 1];
}

// Process 2, [tool_1 select]: next ungraded pair, in order (no assertions exist yet).
export function tool1_selectPreliminaryPair({ pipeline_pairs, preliminary_grades }) {
  return pipeline_pairs.find(p => !preliminary_grades[p.id]) || null;
}

// Process 7, [tool_1 select]: per criterion, the candidate (code or LLM) with the best alignment
// whose false failure rate does not exceed the threshold.
export function tool1_selectAssertions({ criteria, code_assertions, grader_prompts, assertion_alignments, false_failure_threshold }) {
  const candidates = [...code_assertions, ...grader_prompts];
  const selected = [];
  for (const c of criteria) {
    const options = candidates
      .filter(a => a.criterionId === c.id && assertion_alignments[a.id])
      .map(a => ({ a, m: assertion_alignments[a.id] }))
      .filter(({ m }) => (m.ffr ?? 0) <= false_failure_threshold)
      .sort((x, y) => (y.m.alignment ?? -1) - (x.m.alignment ?? -1));
    if (!options.length) continue;
    const { a, m } = options[0];
    selected.push({
      criterionId: c.id, criterionName: c.name, assertionId: a.id, kind: a.kind, name: a.name,
      ...(a.kind === 'code' ? { code: a.code } : { prompt: a.prompt }),
      coverage: m.coverage, ffr: m.ffr, alignment: m.alignment,
    });
  }
  return selected; // selected_assertions_1*
}

// Process 8, [tool_1 evaluate]: alignment of the selected set as a whole plus per-assertion matrices.
export function tool1_alignmentMetrics({ selected_assertions, human_grades, code_results, llm_results }) {
  const byA = resultsByAssertion([...code_results, ...llm_results]);
  const confusion_matrices = selected_assertions.map(s => ({
    assertionId: s.assertionId, name: s.name, criterionName: s.criterionName,
    ...confusion(byA.get(s.assertionId) || new Map(), human_grades),
  }));
  // The set fails an output if any selected assertion fails it.
  const setPass = new Map();
  for (const s of selected_assertions) {
    for (const [pid, pass] of byA.get(s.assertionId) || []) setPass.set(pid, (setPass.get(pid) ?? true) && pass);
  }
  const c = confusion(setPass, human_grades);
  const alignment_metrics = { ...alignmentFromConfusion(c), ...c, assertions: selected_assertions.length };
  return { alignment_metrics, confusion_matrices };
}
