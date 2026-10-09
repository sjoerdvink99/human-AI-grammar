// (assessment_rules: artifact formal) — a small rule language, with
// [tool_2 execute] (run rules on features) and [tool_2 modify] (apply feature feedback).
//
// Syntax, one rule per line ('#' starts a comment):
//   [off] rule <name> <dimension> when affected.<feature> (<|>) <number> [* unaffected.<feature>] [weight <w>]
// A rule fires when the condition holds; it then indicates the dimension is impaired.
import { DIMENSIONS, Dimension, FEATURES, Feature, FeatureFeedback, FeatureVector, RuleScores } from "../types.ts";

export interface Rule {
  name: string;
  dimension: Dimension;
  feature: Feature;
  op: "<" | ">";
  threshold: number;
  relative: boolean;
  weight: number;
  enabled: boolean;
}

export const DEFAULT_RULES = `# Assessment rules — one rule per line.
# [off] rule <name> <dimension> when affected.<feature> (<|>) <number> [* unaffected.<feature>] [weight <w>]
rule rom_elevation range_of_motion when affected.max_arm_elevation < 0.85 * unaffected.max_arm_elevation
rule rom_hand_height range_of_motion when affected.hand_height_max < 0.75 * unaffected.hand_height_max
rule rom_elbow range_of_motion when affected.elbow_angle_at_peak < 150 weight 0.5
rule smooth_peaks smoothness when affected.velocity_peaks > 2.5
rule smooth_jerk smoothness when affected.normalized_jerk > 1.15 * unaffected.normalized_jerk
rule comp_trunk compensation when affected.trunk_tilt_max > 8
rule comp_shoulder compensation when affected.shoulder_elevation_max > 3
`;

const LINE =
  /^(off\s+)?rule\s+([a-z0-9_]+)\s+([a-z_]+)\s+when\s+affected\.([a-z_]+)\s*(<|>)\s*(-?\d+(?:\.\d+)?)(?:\s*\*\s*unaffected\.([a-z_]+))?(?:\s+weight\s+(\d+(?:\.\d+)?))?\s*$/;

export class RuleSyntaxError extends Error {}

export function parseRules(text: string): Rule[] {
  const rules: Rule[] = [];
  text.split("\n").forEach((raw, i) => {
    const line = raw.replace(/#.*$/, "").trim();
    if (!line) return;
    const m = LINE.exec(line);
    if (!m) throw new RuleSyntaxError(`Line ${i + 1}: cannot parse "${raw.trim()}"`);
    const [, off, name, dimension, feature, op, num, relFeature, weight] = m;
    if (!(DIMENSIONS as readonly string[]).includes(dimension)) throw new RuleSyntaxError(`Line ${i + 1}: unknown dimension "${dimension}"`);
    if (!(FEATURES as readonly string[]).includes(feature)) throw new RuleSyntaxError(`Line ${i + 1}: unknown feature "${feature}"`);
    if (relFeature && relFeature !== feature) throw new RuleSyntaxError(`Line ${i + 1}: relative rules must compare the same feature`);
    rules.push({
      name,
      dimension: dimension as Dimension,
      feature: feature as Feature,
      op: op as "<" | ">",
      threshold: Number(num),
      relative: !!relFeature,
      weight: weight ? Number(weight) : 1,
      enabled: !off,
    });
  });
  return rules;
}

export function ruleText(r: Rule): string {
  const rhs = r.relative ? `${r.threshold} * unaffected.${r.feature}` : `${r.threshold}`;
  const w = r.weight !== 1 ? ` weight ${r.weight}` : "";
  return `${r.enabled ? "" : "off "}rule ${r.name} ${r.dimension} when affected.${r.feature} ${r.op} ${rhs}${w}`;
}

export function serializeRules(rules: Rule[]): string {
  const header = DEFAULT_RULES.split("\n").filter((l) => l.startsWith("#")).join("\n");
  return `${header}\n${rules.map(ruleText).join("\n")}\n`;
}

const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));

/** [tool_2 execute]: assessment_rules + affected/unaffected features → rule_scores (P(normal) per dimension). */
export function executeRules(text: string, affected: FeatureVector, unaffected: FeatureVector): RuleScores {
  const rules = parseRules(text).filter((r) => r.enabled);
  const firings = rules.map((r) => {
    const lhs = affected[r.feature];
    const rhs = r.relative ? r.threshold * unaffected[r.feature] : r.threshold;
    const violation = r.op === "<" ? rhs - lhs : lhs - rhs;
    const scale = Math.max(0.1 * Math.abs(rhs), 0.25);
    const degree = sigmoid((4 * violation) / scale);
    return { name: r.name, dimension: r.dimension, feature: r.feature, degree: +degree.toFixed(4), weight: r.weight, lhs, rhs: +rhs.toFixed(3), text: ruleText(r) };
  });
  const scores = {} as Record<Dimension, number | null>;
  for (const d of DIMENSIONS) {
    const fs = firings.filter((f) => f.dimension === d);
    const W = fs.reduce((a, f) => a + f.weight, 0);
    scores[d] = W > 0 ? +(1 - fs.reduce((a, f) => a + f.weight * f.degree, 0) / W).toFixed(4) : null;
  }
  return { scores, firings };
}

/** [tool_2 modify]: assessment_rules_n + feature_feedback → assessment_rules_{n+1}. */
export function modifyRules(text: string, fb: FeatureFeedback): { text: string; note: string } {
  const rules = parseRules(text);
  const matching = rules.filter((r) => r.feature === fb.feature && r.dimension === fb.dimension);
  let note: string;
  switch (fb.action) {
    case "disable":
      if (!matching.length) throw new Error(`No rule uses ${fb.feature} for ${fb.dimension}`);
      matching.forEach((r) => (r.enabled = false));
      note = `Disabled ${matching.map((r) => r.name).join(", ")} (${fb.feature} not relevant to ${fb.dimension})`;
      break;
    case "enable":
      if (!matching.length) throw new Error(`No rule uses ${fb.feature} for ${fb.dimension}`);
      matching.forEach((r) => (r.enabled = true));
      note = `Enabled ${matching.map((r) => r.name).join(", ")}`;
      break;
    case "set_weight": {
      const w = Number(fb.weight);
      if (!Number.isFinite(w) || w <= 0) throw new Error("Weight must be a positive number");
      if (!matching.length) throw new Error(`No rule uses ${fb.feature} for ${fb.dimension}`);
      matching.forEach((r) => (r.weight = w));
      note = `Set weight of ${matching.map((r) => r.name).join(", ")} to ${w}`;
      break;
    }
    case "set_threshold": {
      const t = Number(fb.threshold);
      if (!Number.isFinite(t)) throw new Error("Threshold must be a number");
      if (fb.operator !== "<" && fb.operator !== ">") throw new Error("Operator must be < or >");
      if (matching.length) {
        matching.forEach((r) => Object.assign(r, { op: fb.operator, threshold: t, relative: !!fb.relative, enabled: true }));
        note = `Changed ${matching.map((r) => r.name).join(", ")} to ${fb.feature} ${fb.operator} ${t}${fb.relative ? " × unaffected" : ""}`;
      } else {
        let name = `${fb.dimension.split("_")[0]}_${fb.feature}`;
        while (rules.some((r) => r.name === name)) name += "_2";
        rules.push({ name, dimension: fb.dimension, feature: fb.feature, op: fb.operator, threshold: t, relative: !!fb.relative, weight: 1, enabled: true });
        note = `Added rule ${name}: ${fb.feature} ${fb.operator} ${t}${fb.relative ? " × unaffected" : ""}`;
      }
      break;
    }
    default:
      throw new Error(`Unknown action ${(fb as FeatureFeedback).action}`);
  }
  if (fb.comment?.trim()) note += ` — “${fb.comment.trim()}”`;
  return { text: serializeRules(rules), note };
}
