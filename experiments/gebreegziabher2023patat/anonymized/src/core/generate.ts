import { compileLF, escapeRegex, formatLabel, LFSyntaxError, quote } from './lf';
import { applyAll } from './match';
import type { HumanLabel, LabelingFunction, LFSource, LFStats, Primitive, Row } from './types';

export function lfId(code: string): string {
  let h = 2166136261;
  for (let i = 0; i < code.length; i++) h = Math.imul(h ^ code.charCodeAt(i), 16777619);
  return 'lf' + (h >>> 0).toString(36);
}

export function makeLF(code: string, source: LFSource): LabelingFunction {
  return { id: lfId(code), code, source };
}

export const GENERATE_PARAMS = { minCount: 2, minPrecision: 0.6, perLabel: 10 };

/**
 * P2/P7 tool_1 generate: r4 primitives → r5 candidate LFs (keyword LFs), keeping existing
 * human-made LFs (from spans or the editor) which are carried forward unchanged.
 */
export function generateLFs(primitives: Primitive[], schemaLabels: string[], keep: LabelingFunction[] = []): LabelingFunction[] {
  const { minCount, minPrecision, perLabel } = GENERATE_PARAMS;
  const byLabel = new Map<string, Array<{ code: string; score: number }>>();
  for (const p of primitives) {
    const total = Object.values(p.countsByLabel).reduce((a, b) => a + b, 0);
    let best = '';
    let bestN = 0;
    for (const [lab, n] of Object.entries(p.countsByLabel)) if (n > bestN) { best = lab; bestN = n; }
    if (!best || !schemaLabels.includes(best)) continue;
    const precision = bestN / total;
    if (bestN < minCount || precision < minPrecision) continue;
    const score = precision * Math.log(1 + bestN) * (p.kind === 'bigram' ? 1.1 : 1);
    const code = p.kind === 'word'
      ? `when regex("\\b${escapeRegex(p.value).replace(/"/g, '\\"')}\\w*") -> ${formatLabel(best)}`
      : `when word(${quote(p.value)}) -> ${formatLabel(best)}`;
    const list = byLabel.get(best) ?? [];
    list.push({ code, score });
    byLabel.set(best, list);
  }
  const out = new Map<string, LabelingFunction>();
  for (const lf of keep) if (lf.source !== 'auto') out.set(lf.id, lf);
  for (const list of byLabel.values()) {
    list.sort((a, b) => b.score - a.score);
    for (const { code } of list.slice(0, perLabel)) {
      const lf = makeLF(code, 'auto');
      if (!out.has(lf.id)) out.set(lf.id, lf);
    }
  }
  return [...out.values()];
}

/**
 * P4 tool_1 generate: r13 span selection (+ r3 labels, r5 LFs) → r5_2.
 * One LF per plausible label for the highlighted phrase: labels of human-labelled rows that contain the
 * phrase, else the label given for the row it was highlighted in, else every schema label.
 */
export function generateFromSpan(
  phrase: string,
  rows: Row[],
  humanLabels: HumanLabel[],
  current: LabelingFunction[],
  schemaLabels: string[],
  rowLabel?: string,
): LabelingFunction[] {
  const clean = phrase.trim().replace(/\s+/g, ' ');
  if (!clean) return current;
  const isWordy = /^[\p{L}\p{N}]/u.test(clean) && /[\p{L}\p{N}]$/u.test(clean);
  const fn = isWordy ? 'word' : 'contains';
  const probe = `when ${fn}(${quote(clean)}) -> x`;
  const labById = new Map(humanLabels.map((l) => [l.rowId, l.label]));
  const counts: Record<string, number> = {};
  const firings = applyAll([makeLF(probe, 'span')], rows);
  rows.forEach((r, i) => {
    const lab = labById.get(r.id);
    if (firings[i].length && lab && schemaLabels.includes(lab)) counts[lab] = (counts[lab] ?? 0) + 1;
  });
  let targets = Object.keys(counts).sort((a, b) => counts[b] - counts[a]);
  if (!targets.length) targets = rowLabel && schemaLabels.includes(rowLabel) ? [rowLabel] : schemaLabels;
  const added = targets.map((t) => makeLF(`when ${fn}(${quote(clean)}) -> ${formatLabel(t)}`, 'span'));
  const ids = new Set(current.map((l) => l.id));
  return [...current, ...added.filter((l) => !ids.has(l.id))];
}

export function lfStats(lfs: LabelingFunction[], rows: Row[], humanLabels: HumanLabel[]): Map<string, LFStats> {
  const labById = new Map(humanLabels.map((l) => [l.rowId, l.label]));
  const firings = applyAll(lfs, rows);
  const acc = lfs.map(() => ({ hits: 0, labeledHits: 0, correct: 0 }));
  rows.forEach((row, i) => {
    const gold = labById.get(row.id);
    for (const f of firings[i]) {
      const a = acc[f.lfIndex];
      a.hits++;
      if (gold !== undefined) { a.labeledHits++; if (gold === f.label) a.correct++; }
    }
  });
  const out = new Map<string, LFStats>();
  lfs.forEach((lf, j) => {
    const a = acc[j];
    out.set(lf.id, {
      hits: a.hits,
      coverage: rows.length ? a.hits / rows.length : 0,
      labeledHits: a.labeledHits,
      accuracy: a.labeledHits ? a.correct / a.labeledHits : null,
    });
  });
  return out;
}

export const SELECT_PARAMS = { minAccuracy: 0.7, minLabeledHits: 2, maxCoverage: 0.6, maxAuto: 40 };

/**
 * P2/P7 tool_1 select: r5 → r6. Keeps LFs that parse, vote for a schema label, and are accurate on
 * human labels. Human-made LFs are kept unless clearly wrong.
 */
export function selectLFs(candidates: LabelingFunction[], rows: Row[], humanLabels: HumanLabel[], schemaLabels: string[]): LabelingFunction[] {
  const stats = lfStats(candidates, rows, humanLabels);
  const valid = candidates.filter((lf) => {
    const p = compileLF(lf.code);
    return !(p instanceof LFSyntaxError) && schemaLabels.includes(p.label);
  });
  const human = valid.filter((lf) => {
    if (lf.source === 'auto') return false;
    const s = stats.get(lf.id)!;
    return !(s.labeledHits >= 3 && (s.accuracy ?? 1) < 0.5);
  });
  const auto = valid
    .filter((lf) => {
      if (lf.source !== 'auto') return false;
      const s = stats.get(lf.id)!;
      return s.labeledHits >= SELECT_PARAMS.minLabeledHits && (s.accuracy ?? 0) >= SELECT_PARAMS.minAccuracy && s.coverage <= SELECT_PARAMS.maxCoverage;
    })
    .sort((a, b) => {
      const sa = stats.get(a.id)!, sb = stats.get(b.id)!;
      return (sb.accuracy ?? 0) * Math.log(1 + sb.hits) - (sa.accuracy ?? 0) * Math.log(1 + sa.hits);
    })
    .slice(0, SELECT_PARAMS.maxAuto);
  return [...human, ...auto];
}

