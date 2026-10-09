// Deterministic tool steps (tool_1, tool_2). Pure functions, unit-tested in tests/tools.test.ts.
import type {
  Agreement, AlignItem, CellSummary, Criterion, CriterionSummary, Evaluation, ExperimentSpec,
  GenConfig, GenerationRequest, HistoryEntry, HumanGrade, JudgeRequest, MetaSummary, MetaVerdict,
  Output, OutputScore, RestoredSetup, RunSettings, SuggestRequest, TextItem,
} from "./types";

export const PASS_THRESHOLD = 4;
export const INPUT_PLACEHOLDER = "{{input}}";

export function uid(prefix = "id"): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

/** Fill the prompt template (r1) with one input. Appends the input if no placeholder is present. */
export function fillPrompt(prompt: string, input: string): string {
  return prompt.includes(INPUT_PLACEHOLDER)
    ? prompt.split(INPUT_PLACEHOLDER).join(input)
    : `${prompt}\n\n${input}`;
}

/** [tool_1 compose] r1 + r2 + r4 + r5 → r6 (also r31 + r30 → r32). */
export function composeGenerationRequests(
  prompt: string, inputs: TextItem[], configs: GenConfig[], settings: Pick<RunSettings, "repetitions">,
): GenerationRequest[] {
  const reqs: GenerationRequest[] = [];
  for (const input of inputs)
    for (const config of configs)
      for (let rep = 0; rep < Math.max(1, settings.repetitions); rep++)
        reqs.push({
          inputId: input.id, configId: config.id, rep, model: config.model,
          system: config.system, prompt: fillPrompt(prompt, input.text),
        });
  return reqs;
}

/** [tool_1 compose] r1 + r7 + r3 → r8 (also r27, r34, r54). One request per output with all criteria. */
export function composeJudgeRequests(
  task: string, outputs: Output[], inputs: TextItem[], criteria: Criterion[],
): JudgeRequest[] {
  const byId = new Map(inputs.map((i) => [i.id, i.text]));
  return outputs.map((o) => ({
    outputId: o.id, task, input: byId.get(o.inputId) ?? "", output: o.text, criteria,
  }));
}

/** [tool_1 compose] r1 + r3 → r17 */
export function composeSuggestRequest(task: string, existing: Criterion[]): SuggestRequest {
  return { task, existing };
}

/** Validate a judge response against the request: one evaluation per criterion, score clamped 1..5, evidence must occur in output. */
export function validateEvaluations(req: JudgeRequest, raw: unknown): Evaluation[] {
  const list = Array.isArray(raw) ? raw : [];
  return req.criteria.map((c) => {
    const found = list.find((e: any) => e && (e.criterionId === c.id || e.criterion === c.name)) as any;
    const score = Math.min(5, Math.max(1, Math.round(Number(found?.score) || 1)));
    const evidence = (Array.isArray(found?.evidence) ? found.evidence : [])
      .map(String).filter((q: string) => q.trim() && req.output.includes(q));
    return {
      outputId: req.outputId, criterionId: c.id, score,
      rationale: found ? String(found.rationale ?? "") : "(judge returned no result for this criterion)",
      evidence,
    };
  });
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/** [tool_1 evaluate] r9 → r10 */
export function summarizeByCriterion(outputs: Output[], evals: Evaluation[]): CriterionSummary[] {
  const cfgOf = new Map(outputs.map((o) => [o.id, o.configId]));
  const groups = new Map<string, number[]>();
  for (const e of evals) {
    const cfg = cfgOf.get(e.outputId);
    if (cfg === undefined) continue;
    const k = `${cfg}\u0000${e.criterionId}`;
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(e.score);
  }
  return [...groups].map(([k, s]) => {
    const [configId, criterionId] = k.split("\u0000");
    return { configId, criterionId, mean: mean(s), passRate: s.filter((x) => x >= PASS_THRESHOLD).length / s.length, n: s.length };
  });
}

/** [tool_1 evaluate] r9 → r11 */
export function scoreOutputs(evals: Evaluation[]): OutputScore[] {
  const g = new Map<string, number[]>();
  for (const e of evals) (g.get(e.outputId) ?? g.set(e.outputId, []).get(e.outputId)!).push(e.score);
  return [...g].map(([outputId, s]) => ({ outputId, overall: mean(s) }));
}

/** [tool_1 extract] r20 → r21 rationale, r22 scores of that output, r23 evidence spans */
export function extractEvaluationDetail(selected: Evaluation, all: Evaluation[]) {
  return {
    rationale: selected.rationale,
    scores: all.filter((e) => e.outputId === selected.outputId).map((e) => ({ criterionId: e.criterionId, score: e.score })),
    evidence: selected.evidence,
  };
}

/** [tool_1 translate] helper: split text into segments marked by evidence spans (for r24). */
export function highlightSegments(text: string, spans: string[]): { text: string; hit: boolean }[] {
  const marks: [number, number][] = [];
  for (const s of spans) {
    if (!s) continue;
    let i = text.indexOf(s);
    while (i >= 0) { marks.push([i, i + s.length]); i = text.indexOf(s, i + s.length); }
  }
  marks.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const m of marks) {
    const last = merged[merged.length - 1];
    if (last && m[0] <= last[1]) last[1] = Math.max(last[1], m[1]); else merged.push([...m]);
  }
  const out: { text: string; hit: boolean }[] = [];
  let pos = 0;
  for (const [a, b] of merged) {
    if (a > pos) out.push({ text: text.slice(pos, a), hit: false });
    out.push({ text: text.slice(a, b), hit: true });
    pos = b;
  }
  if (pos < text.length) out.push({ text: text.slice(pos), hit: false });
  return out;
}

// ---------- seeded RNG ----------
export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 1_000_000) / 1_000_000; };
}

function shuffle<T>(xs: T[], rand: () => number): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/** [tool_2 assign] r13 → r14 — k-means with k-means++ init, deterministic for a seed. */
export function kmeans(vectors: number[][], k: number, seed = 1, iters = 50): number[] {
  const n = vectors.length;
  if (n === 0) return [];
  k = Math.max(1, Math.min(k, n));
  const rand = rng(seed);
  const d2 = (a: number[], b: number[]) => a.reduce((s, x, i) => s + (x - (b[i] ?? 0)) ** 2, 0);
  const centers: number[][] = [vectors[Math.floor(rand() * n)]];
  while (centers.length < k) {
    const dists = vectors.map((v) => Math.min(...centers.map((c) => d2(v, c))));
    const total = dists.reduce((a, b) => a + b, 0);
    if (total === 0) { centers.push(vectors[centers.length % n]); continue; }
    let r = rand() * total, idx = 0;
    while (r > dists[idx] && idx < n - 1) { r -= dists[idx]; idx++; }
    centers.push(vectors[idx]);
  }
  let assign = new Array(n).fill(0);
  for (let it = 0; it < iters; it++) {
    const next = vectors.map((v) => {
      let best = 0, bd = Infinity;
      centers.forEach((c, j) => { const d = d2(v, c); if (d < bd) { bd = d; best = j; } });
      return best;
    });
    const changed = next.some((a, i) => a !== assign[i]);
    assign = next;
    for (let j = 0; j < k; j++) {
      const members = vectors.filter((_, i) => assign[i] === j);
      if (members.length) centers[j] = members[0].map((_, d) => mean(members.map((m) => m[d])));
    }
    if (!changed && it > 0) break;
  }
  return assign;
}

/** [tool_1 select] r12 + r14 → r2 / r31 — stratified sample: up to perCluster items from each chosen cluster. */
export function stratifiedSample(
  items: TextItem[], clusters: Record<string, string>, clusterIds: string[] | null, perCluster: number, seed = 1,
): TextItem[] {
  const rand = rng(seed);
  const byCluster = new Map<string, TextItem[]>();
  for (const it of items) {
    const c = clusters[it.id];
    if (c === undefined || (clusterIds && !clusterIds.includes(c))) continue;
    (byCluster.get(c) ?? byCluster.set(c, []).get(c)!).push(it);
  }
  return [...byCluster.keys()].sort().flatMap((c) => shuffle(byCluster.get(c)!, rand).slice(0, perCluster));
}

/** [tool_1 select] r30 + r12 + r14 → r31 */
export function selectExperimentInputs(dataset: TextItem[], clusters: Record<string, string>, spec: ExperimentSpec) {
  return stratifiedSample(dataset, clusters, spec.clusterIds.length ? spec.clusterIds : null, spec.perCluster, spec.seed);
}

/** [human select] helper for P9: sample n (input, output) pairs → r25 */
export function sampleAlignItems(outputs: Output[], inputs: TextItem[], n: number, seed = 1): AlignItem[] {
  const byId = new Map(inputs.map((i) => [i.id, i.text]));
  return shuffle(outputs, rng(seed)).slice(0, n).map((o) => ({ id: o.id, input: byId.get(o.inputId) ?? "", output: o.text }));
}

/** [tool_1 evaluate] r26 + r28 → r29 — percent agreement and Cohen's kappa per criterion. */
export function agreement(
  grades: Record<string, HumanGrade>, judge: Evaluation[], criteria: Criterion[],
): Agreement[] {
  return criteria.map((c) => {
    const pairs: [boolean, boolean][] = [];
    for (const e of judge) {
      if (e.criterionId !== c.id) continue;
      const h = grades[gradeKey(e.outputId, c.id)];
      if (!h) continue;
      pairs.push([h === "pass", e.score >= PASS_THRESHOLD]);
    }
    const n = pairs.length;
    if (!n) return { criterionId: c.id, n, agreement: 0, kappa: null };
    const po = pairs.filter(([a, b]) => a === b).length / n;
    const pa = pairs.filter(([a]) => a).length / n;
    const pb = pairs.filter(([, b]) => b).length / n;
    const pe = pa * pb + (1 - pa) * (1 - pb);
    return { criterionId: c.id, n, agreement: po, kappa: pe === 1 ? null : (po - pe) / (1 - pe) };
  });
}
export const gradeKey = (itemId: string, criterionId: string) => `${itemId}::${criterionId}`;

/** [tool_1 evaluate] r35 → r36, r37, r38 */
export function summarizeExperiment(
  outputs: Output[], evals: Evaluation[], clusters: Record<string, string>,
) {
  const outById = new Map(outputs.map((o) => [o.id, o]));
  const g = new Map<string, number[]>();
  const byCfg = new Map<string, number[]>();
  const byCl = new Map<string, number[]>();
  const push = (m: Map<string, number[]>, k: string, v: number) => (m.get(k) ?? m.set(k, []).get(k)!).push(v);
  for (const e of evals) {
    const o = outById.get(e.outputId);
    if (!o) continue;
    const cl = clusters[o.inputId] ?? "?";
    push(g, [o.configId, cl, e.criterionId].join("\u0000"), e.score);
    push(byCfg, o.configId, e.score);
    push(byCl, cl, e.score);
  }
  const cells: CellSummary[] = [...g].map(([k, s]) => {
    const [configId, cluster, criterionId] = k.split("\u0000");
    return { configId, cluster, criterionId, mean: mean(s), passRate: s.filter((x) => x >= PASS_THRESHOLD).length / s.length, n: s.length };
  });
  const perConfig = Object.fromEntries([...byCfg].map(([k, s]) => [k, mean(s)]));
  const perCluster = Object.fromEntries([...byCl].map(([k, s]) => [k, mean(s)]));
  return { cells, perConfig, perCluster };
}

/** [tool_1 translate] r36 → heatmap matrix (config × cluster mean over criteria) for r39 */
export function heatmapMatrix(cells: CellSummary[], criterionId: string | null) {
  const rows = [...new Set(cells.map((c) => c.configId))];
  const cols = [...new Set(cells.map((c) => c.cluster))].sort();
  const value = (r: string, c: string) => {
    const xs = cells.filter((x) => x.configId === r && x.cluster === c && (!criterionId || x.criterionId === criterionId));
    return xs.length ? mean(xs.map((x) => x.mean)) : null;
  };
  return { rows, cols, values: rows.map((r) => cols.map((c) => value(r, c))) };
}

/** [tool_1 evaluate] r35 + r40 → r41, r42 */
export function summarizeMeta(evals: Evaluation[], verdicts: MetaVerdict[]): MetaSummary[] {
  const crit = [...new Set(verdicts.map((v) => v.criterionId))];
  return crit.map((cid) => {
    const vs = verdicts.filter((v) => v.criterionId === cid);
    const diffs = vs.map((v) => {
      const e = evals.find((x) => x.outputId === v.outputId && x.criterionId === cid);
      return e ? Math.abs(e.score - v.suggestedScore) : 0;
    });
    return { criterionId: cid, n: vs.length, agreementRate: vs.filter((v) => v.agrees).length / (vs.length || 1), meanAbsDiff: mean(diffs) };
  });
}

/** [tool_1 compose] r4 + r3 + r10 → r48 entry */
export function composeHistoryEntry(configs: GenConfig[], criteria: Criterion[], summaries: CriterionSummary[]): HistoryEntry {
  return { id: uid("run"), at: new Date().toISOString(), configs, criteria, summaries };
}

/** [tool_1 translate] r48 → series for r49: mean pass rate per run and per config */
export function historySeries(history: HistoryEntry[]) {
  return history.map((h, i) => ({
    index: i, id: h.id, at: h.at,
    passRate: mean(h.summaries.map((s) => s.passRate)),
    meanScore: mean(h.summaries.map((s) => s.mean)),
  }));
}

/** [tool_1 extract] r50 → r51 */
export function extractSetup(entry: HistoryEntry): RestoredSetup {
  return { configs: structuredClone(entry.configs), criteria: structuredClone(entry.criteria) };
}

/** Parse pasted text into items: one per non-empty line, or one per block separated by blank lines / "---". */
export function parseItems(text: string, mode: "lines" | "blocks" = "lines"): string[] {
  const parts = mode === "lines" ? text.split(/\r?\n/) : text.split(/\n\s*(?:---)?\s*\n/);
  return parts.map((s) => s.trim()).filter(Boolean);
}

/** Run async tasks with a concurrency limit, reporting progress. */
export async function pool<T, R>(
  items: T[], limit: number, fn: (item: T, i: number) => Promise<R>, onDone?: (done: number, r: R | Error, i: number) => void,
): Promise<(R | Error)[]> {
  const results: (R | Error)[] = new Array(items.length);
  let next = 0, done = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      try { results[i] = await fn(items[i], i); } catch (e) { results[i] = e instanceof Error ? e : new Error(String(e)); }
      onDone?.(++done, results[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
  return results;
}

/** Accepts JSONL/JSON objects with input/output fields, or CSV with input,output columns. */
export function parsePairs(raw: string): { input: string; output: string }[] {
  const t = raw.trim();
  if (!t) return [];
  if (t.startsWith("[")) {
    try { return (JSON.parse(t) as any[]).map((o) => ({ input: String(o.input ?? ""), output: String(o.output ?? "") })).filter((p) => p.output); } catch { /* fallthrough */ }
  }
  if (t.startsWith("{")) {
    return t.split(/\r?\n/).filter(Boolean).flatMap((l) => { try { const o = JSON.parse(l); return [{ input: String(o.input ?? ""), output: String(o.output ?? "") }]; } catch { return []; } }).filter((p) => p.output);
  }
  // simple tab- or "|||"-separated lines
  return t.split(/\r?\n/).map((l) => l.split(/\t|\|\|\|/)).filter((p) => p.length >= 2).map(([input, ...rest]) => ({ input: input.trim(), output: rest.join(" ").trim() }));
}

