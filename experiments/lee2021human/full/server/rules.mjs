// tool_2 — rule-based assessment model.
// assessment_rules is a small DSL, one rule per line:
//   <dimension>: <basis>(<feature>) <op> <threshold>
// basis ∈ affected | ratio   (ratio = affected / unaffected)
// op    ∈ >= | <= | > | <
// Lines starting with '#' are comments. One rule per feature.

import { DIMENSIONS, FEATURES, FEATURE_NAMES, ratios } from './kinematics.mjs';

const RULE_RE = /^\s*([a-z_]+)\s*:\s*(affected|ratio)\(\s*([a-z_]+)\s*\)\s*(>=|<=|>|<)\s*(-?\d+(?:\.\d+)?)\s*$/;

export function formatRule(r) {
  return `${r.dimension}: ${r.basis}(${r.feature}) ${r.op} ${r.threshold}`;
}

export function defaultRulesText() {
  const lines = ['# Therapist-defined rules: <dimension>: <affected|ratio>(<feature>) <op> <threshold>'];
  for (const d of DIMENSIONS) {
    for (const f of FEATURE_NAMES) {
      const meta = FEATURES[f];
      if (meta.dimension === d && meta.inDefaultRules) lines.push(formatRule({ dimension: d, feature: f, ...meta.defaultRule }));
    }
  }
  return lines.join('\n');
}

/** Parse rule text; throws with a line number on invalid input. */
export function parseRules(text) {
  const rules = [];
  const seen = new Set();
  String(text).split('\n').forEach((line, i) => {
    if (!line.trim() || line.trim().startsWith('#')) return;
    const m = RULE_RE.exec(line);
    if (!m) throw new Error(`rule line ${i + 1}: cannot parse "${line.trim()}"`);
    const [, dimension, basis, feature, op, threshold] = m;
    if (!DIMENSIONS.includes(dimension)) throw new Error(`rule line ${i + 1}: unknown dimension ${dimension}`);
    if (!FEATURES[feature]) throw new Error(`rule line ${i + 1}: unknown feature ${feature}`);
    if (seen.has(feature)) throw new Error(`rule line ${i + 1}: feature ${feature} already has a rule`);
    seen.add(feature);
    rules.push({ dimension, basis, feature, op, threshold: Number(threshold) });
  });
  return rules;
}

const compare = (v, op, t) => (op === '>=' ? v >= t : op === '<=' ? v <= t : op === '>' ? v > t : v < t);

/** tool_2 execute: rule_scores = fraction of satisfied rules per dimension (null if a dimension has no rules). */
export function executeRules(rulesText, affected, unaffected) {
  const rules = parseRules(rulesText);
  const rat = ratios(affected, unaffected);
  const details = rules.map((r) => {
    const value = r.basis === 'ratio' ? rat[r.feature] : affected[r.feature];
    const satisfied = value === null || value === undefined ? false : compare(value, r.op, r.threshold);
    return { ...r, value, satisfied };
  });
  const scores = {};
  for (const d of DIMENSIONS) {
    const ds = details.filter((x) => x.dimension === d);
    scores[d] = ds.length ? Number((ds.filter((x) => x.satisfied).length / ds.length).toFixed(3)) : null;
  }
  return { scores, details };
}

/**
 * tool_2 modify: apply feature_feedback to the rules and return new rule text.
 * feedback = { feature, action: 'include' | 'remove' | 'threshold', threshold? }
 */
export function modifyRules(rulesText, feedback) {
  const { feature, action } = feedback || {};
  if (!FEATURES[feature]) throw new Error(`unknown feature ${feature}`);
  const rules = parseRules(rulesText);
  const existing = rules.find((r) => r.feature === feature);
  const lines = String(rulesText).split('\n');
  const lineIdx = lines.findIndex((l) => { const m = RULE_RE.exec(l); return m && m[3] === feature; });
  if (action === 'remove') {
    if (!existing) throw new Error(`${feature} has no rule to remove`);
    lines.splice(lineIdx, 1);
  } else if (action === 'include') {
    if (existing) throw new Error(`${feature} is already included`);
    const meta = FEATURES[feature];
    const threshold = Number.isFinite(Number(feedback.threshold)) && feedback.threshold !== '' && feedback.threshold !== undefined ? Number(feedback.threshold) : meta.defaultRule.threshold;
    lines.push(formatRule({ dimension: meta.dimension, feature, basis: meta.defaultRule.basis, op: meta.defaultRule.op, threshold }));
  } else if (action === 'threshold') {
    if (!existing) throw new Error(`${feature} has no rule; include it first`);
    const t = Number(feedback.threshold);
    if (!Number.isFinite(t) || feedback.threshold === '' || feedback.threshold === null) throw new Error('threshold must be a number');
    lines[lineIdx] = formatRule({ ...existing, threshold: t });
  } else {
    throw new Error(`unknown action ${action}`);
  }
  const text = lines.join('\n');
  parseRules(text);
  return text;
}
