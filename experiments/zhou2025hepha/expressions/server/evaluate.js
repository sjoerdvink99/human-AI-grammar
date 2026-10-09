// [tool evaluate] steps: rule_accuracy (per rule, on the holdout) and predicate_importance.
import { applyRules, firstMatch } from './rules.js';

/**
 * rules + holdout_features + holdout_labels (+ auto_labels on the pool) -> rule_accuracy
 */
export function evaluateRules(rules, holdoutFeatures, holdoutLabels, autoLabels = {}, manualLabels = {}) {
  const perRule = rules.map(() => ({ holdoutFired: 0, holdoutCorrect: 0, poolCoverage: 0, trainFired: 0, trainCorrect: 0 }));
  let covered = 0, correct = 0, total = 0;
  const confusion = {};
  for (const [id, truth] of Object.entries(holdoutLabels)) {
    const f = holdoutFeatures[id];
    total++;
    const i = f ? firstMatch(rules, f) : -1;
    const pred = i >= 0 ? rules[i].label : '(none)';
    confusion[truth] ??= {};
    confusion[truth][pred] = (confusion[truth][pred] || 0) + 1;
    if (i < 0) continue;
    covered++;
    perRule[i].holdoutFired++;
    if (rules[i].label === truth) { correct++; perRule[i].holdoutCorrect++; }
  }
  for (const a of Object.values(autoLabels)) if (a.rule >= 0 && perRule[a.rule]) perRule[a.rule].poolCoverage++;
  for (const [id, y] of Object.entries(manualLabels)) {
    const a = autoLabels[id];
    if (a && a.rule >= 0 && perRule[a.rule]) {
      perRule[a.rule].trainFired++;
      if (a.label === y) perRule[a.rule].trainCorrect++;
    }
  }
  return {
    perRule: perRule.map((r) => ({ ...r, precision: r.holdoutFired ? r.holdoutCorrect / r.holdoutFired : null })),
    overall: {
      holdoutTotal: total,
      coverage: total ? covered / total : 0,
      precision: covered ? correct / covered : null, // accuracy among covered holdout images
      accuracy: total ? correct / total : 0, // abstentions count as wrong
      poolCoverage: Object.keys(autoLabels).length
        ? Object.values(autoLabels).filter((a) => a.label !== null).length / Object.keys(autoLabels).length
        : 0,
    },
    confusion,
  };
}

function entropy(labels) {
  const n = labels.length;
  if (!n) return 0;
  const counts = {};
  for (const l of labels) counts[l] = (counts[l] || 0) + 1;
  return -Object.values(counts).reduce((s, c) => s + (c / n) * Math.log2(c / n), 0);
}

/**
 * predicate_importance: for every predicate,
 *  - ablation: holdout accuracy drop when every condition on it is removed from the rules
 *  - infoGain: information gain of the predicate's raw values about the holdout labels
 *    (shows predicates that could help even when no rule uses them yet)
 */
export function predicateImportance(rules, predicates, holdoutFeatures, holdoutLabels) {
  const base = evaluateRules(rules, holdoutFeatures, holdoutLabels).overall.accuracy;
  const ids = Object.keys(holdoutLabels).filter((id) => holdoutFeatures[id]);
  const H = entropy(ids.map((id) => holdoutLabels[id]));
  return predicates.map((p) => {
    const used = rules.filter((r) => r.enabled && r.conds.some((c) => c.pred === p.name)).length;
    const ablated = rules.map((r) => ({ ...r, conds: r.conds.filter((c) => c.pred !== p.name) }));
    const ablAcc = evaluateRules(ablated, holdoutFeatures, holdoutLabels).overall.accuracy;
    const groups = {};
    for (const id of ids) {
      const v = String(holdoutFeatures[id][p.name] ?? 'missing');
      (groups[v] ??= []).push(holdoutLabels[id]);
    }
    const cond = Object.values(groups).reduce((s, g) => s + (g.length / ids.length) * entropy(g), 0);
    return { predicate: p.name, usedInRules: used, ablation: base - ablAcc, infoGain: ids.length ? H - cond : 0 };
  });
}

export { applyRules };
