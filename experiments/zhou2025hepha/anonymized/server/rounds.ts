// Processes 2 and 3: [tool generate] → [tool assign] → [tool evaluate] → [tool select], producing a Round.
// Process 4 tail: [tool assign] → [tool evaluate] on human-edited rules.
import type { Project, Round } from "../shared/types.ts";
import { diagnose, evaluateRules, suggest } from "./evaluate.ts";
import { applyRules, parseRules, synthesize } from "../shared/rules.ts";

/** Runs after every human assign (processes 2 and 3). */
export function runLearnedRound(p: Project): Round {
  const rulesSource = synthesize(p.schema, p.records, p.humanLabels, p.labels.vocabulary); // [tool generate] r10
  const { rules } = parseRules(rulesSource);
  const { ruleLabels, firedBy } = applyRules(rules, p.records); // [tool assign] r11
  const humanLabels = { ...p.humanLabels }; // r9 version used in this round
  const evaluation = evaluateRules(rules, ruleLabels, firedBy, p.labels.gold, humanLabels); // [tool evaluate] r12
  const suggestions = suggest(rules, ruleLabels, firedBy, evaluation, p.labels.gold, humanLabels); // [tool select] r13
  return pushRound(p, { origin: "learned", humanLabels, rulesSource, ruleLabels, firedBy, evaluation, suggestions });
}

/** Process 4: human-modified rules (r10_3) → [tool assign] r11_3 → [tool evaluate] r12. r9 and r13 are not in this state. */
export function runEditedRound(p: Project, rulesSource: string): Round {
  const { rules, errors } = parseRules(rulesSource, p.schema, p.labels.vocabulary);
  if (errors.length) throw Object.assign(new Error("rule errors"), { errors });
  const { ruleLabels, firedBy } = applyRules(rules, p.records);
  const evaluation = evaluateRules(rules, ruleLabels, firedBy, p.labels.gold, null);
  return pushRound(p, { origin: "edited", humanLabels: null, rulesSource, ruleLabels, firedBy, evaluation, suggestions: null });
}

/** Process 4 first step: r15 diagnostics for the current rules. */
export function diagnoseCurrent(p: Project) {
  const round = p.rounds[p.currentRound];
  if (!round) return [];
  const { rules } = parseRules(round.rulesSource);
  return diagnose(rules, p.records, p.labels.gold);
}

function pushRound(p: Project, r: Omit<Round, "n" | "createdAt">): Round {
  const round: Round = { n: p.rounds.length + 1, createdAt: new Date().toISOString(), ...r };
  p.rounds.push(round);
  p.currentRound = p.rounds.length - 1;
  return round;
}
