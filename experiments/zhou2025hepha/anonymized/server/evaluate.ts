// [tool evaluate] → r12 per-rule metrics, [tool select] → r13 suggestions,
// [tool evaluate] (process 4) → r15 per-condition diagnostics.
import type {
  AttributeRecord,
  ConditionDiagnostic,
  Evaluation,
  Rule,
  RuleMetrics,
  Suggestion,
} from "../shared/types.ts";
import { ABSTAIN, applyRules, conditionText } from "../shared/rules.ts";

function ratio(a: number, b: number): number | null {
  return b === 0 ? null : a / b;
}

/**
 * r12. `humanLabels` (r9) is optional because process 4 evaluates without r9 in its state:
 * then training metrics are null and only coverage + gold (r3) metrics are computed.
 */
export function evaluateRules(
  rules: Rule[],
  ruleLabels: Record<string, string>,
  firedBy: Record<string, number[]>,
  gold: Record<string, string>,
  humanLabels: Record<string, string> | null,
): Evaluation {
  const ids = Object.keys(ruleLabels);
  const total = ids.length;
  const metrics: RuleMetrics[] = rules.map((_, i) => ({
    rule: i,
    fires: 0,
    wins: 0,
    coverage: 0,
    trainCovered: humanLabels ? 0 : null,
    trainPrecision: null,
    goldCovered: 0,
    goldPrecision: null,
  }));
  const trainCorrect = rules.map(() => 0);
  const goldCorrect = rules.map(() => 0);
  let covered = 0;
  let tAll = 0,
    tOk = 0,
    gAll = 0,
    gOk = 0;
  for (const id of ids) {
    const fired = firedBy[id] ?? [];
    fired.forEach((i) => metrics[i].fires++);
    const label = ruleLabels[id];
    const winner = fired[0];
    if (label !== ABSTAIN) covered++;
    if (winner !== undefined) metrics[winner].wins++;
    if (humanLabels && humanLabels[id] !== undefined) {
      tAll++;
      if (label === humanLabels[id]) tOk++;
      if (winner !== undefined) {
        metrics[winner].trainCovered!++;
        if (label === humanLabels[id]) trainCorrect[winner]++;
      }
    }
    if (gold[id] !== undefined) {
      gAll++;
      if (label === gold[id]) gOk++;
      if (winner !== undefined) {
        metrics[winner].goldCovered++;
        if (label === gold[id]) goldCorrect[winner]++;
      }
    }
  }
  metrics.forEach((m, i) => {
    m.coverage = total ? m.wins / total : 0;
    if (humanLabels) m.trainPrecision = ratio(trainCorrect[i], m.trainCovered!);
    m.goldPrecision = ratio(goldCorrect[i], m.goldCovered);
  });
  return {
    rules: metrics,
    overall: {
      total,
      covered,
      coverage: total ? covered / total : 0,
      trainAccuracy: humanLabels ? ratio(tOk, tAll) : null,
      goldAccuracy: ratio(gOk, gAll),
      goldCount: gAll,
    },
  };
}

/** r13: images worth reviewing next, ranked. Already human-labelled images are only suggested when rules disagree. */
export function suggest(
  rules: Rule[],
  ruleLabels: Record<string, string>,
  firedBy: Record<string, number[]>,
  evaluation: Evaluation,
  gold: Record<string, string>,
  humanLabels: Record<string, string>,
  limit = 12,
): Suggestion[] {
  const out: Suggestion[] = [];
  for (const [id, label] of Object.entries(ruleLabels)) {
    const fired = firedBy[id] ?? [];
    const human = humanLabels[id];
    if (human !== undefined) {
      if (label !== human)
        out.push({ imageId: id, reason: "disagrees-with-human", score: 4, detail: `you said "${human}", rules say "${label}"` });
      continue;
    }
    if (gold[id] !== undefined && label !== ABSTAIN && label !== gold[id]) {
      out.push({ imageId: id, reason: "disagrees-with-gold", score: 3, detail: `known label "${gold[id]}", rules say "${label}"` });
      continue;
    }
    if (label === ABSTAIN) {
      out.push({ imageId: id, reason: "uncovered", score: 2, detail: "no rule applies" });
      continue;
    }
    const m = evaluation.rules[fired[0]];
    const p = m.trainPrecision ?? m.goldPrecision;
    const support = m.trainCovered ?? m.goldCovered;
    // Overlap is normal in a decision list; it only matters when the deciding rule is not well supported.
    const labels = new Set(fired.map((i) => rules[i].label));
    if (labels.size > 1 && ((p !== null && p < 1) || support < 3)) {
      out.push({ imageId: id, reason: "conflict", score: 1.8, detail: `rules disagree: ${[...labels].join(" vs ")}` });
      continue;
    }
    if ((p !== null && p < 0.9) || support <= 1) {
      out.push({
        imageId: id,
        reason: "weak-rule",
        score: 1 + (1 - (p ?? 0.5)) - support * 0.01,
        detail: `decided by rule ${fired[0] + 1} with ${support} supporting example(s)`,
      });
    }
  }
  // Stable, deterministic order: score desc, then id.
  out.sort((a, b) => b.score - a.score || a.imageId.localeCompare(b.imageId));
  return out.slice(0, limit);
}

/** r15: how much each condition (and each whole rule) contributes. Uses only r6, r10, r3. */
export function diagnose(rules: Rule[], records: AttributeRecord[], gold: Record<string, string>): ConditionDiagnostic[] {
  const base = applyRules(rules, records);
  const baseEval = evaluateRules(rules, base.ruleLabels, base.firedBy, gold, null);
  const out: ConditionDiagnostic[] = [];
  rules.forEach((rule, ri) => {
    const variants: { ci: number; text: string; rules: Rule[] }[] = [
      { ci: -1, text: `remove rule ${ri + 1}`, rules: rules.filter((_, j) => j !== ri) },
      ...rule.conditions.map((c, ci) => ({
        ci,
        text: `drop "${conditionText(c)}"`,
        rules: rules.map((r, j) => (j === ri ? { ...r, conditions: r.conditions.filter((_, k) => k !== ci) } : r)),
      })),
    ];
    for (const v of variants) {
      if (v.ci >= 0 && rule.conditions.length === 1) continue; // dropping the only condition = match everything
      const a = applyRules(v.rules, records);
      const e = evaluateRules(v.rules, a.ruleLabels, a.firedBy, gold, null);
      const winsWithout = v.ci === -1 ? 0 : e.rules[ri].wins;
      out.push({
        rule: ri,
        condition: v.ci,
        text: v.text,
        winsWithout,
        deltaWins: winsWithout - baseEval.rules[ri].wins,
        goldAccuracyWithout: e.overall.goldAccuracy,
        deltaGoldAccuracy:
          e.overall.goldAccuracy !== null && baseEval.overall.goldAccuracy !== null
            ? e.overall.goldAccuracy - baseEval.overall.goldAccuracy
            : null,
      });
    }
  });
  return out;
}
