// Deterministic rubric (r8) operations: the [tool compose] and [tool extract] steps,
// plus the edit helpers behind P4 [human modify]. Pure functions; every change
// returns a new Rubric with version + 1.
import type { Labeling, Rubric, Rule, Example } from "./types";

export const emptyRubric = (): Rubric => ({ version: 1, rules: [] });

let counter = 0;
export function newRuleId(): string {
  counter += 1;
  return `R${Date.now().toString(36).slice(-4)}${counter}`;
}

function bump(rubric: Rubric, rules: Rule[]): Rubric {
  return { version: rubric.version + 1, rules };
}

function mapRules(rules: Rule[], fn: (r: Rule) => Rule | null): Rule[] {
  const out: Rule[] = [];
  for (const r of rules) {
    const mapped = fn(r);
    if (mapped) out.push({ ...mapped, children: mapRules(mapped.children, fn) });
  }
  return out;
}

export function flatten(rules: Rule[], depth = 0, parentId: string | null = null) {
  const out: { rule: Rule; depth: number; parentId: string | null }[] = [];
  for (const r of rules) {
    out.push({ rule: r, depth, parentId });
    out.push(...flatten(r.children, depth + 1, r.id));
  }
  return out;
}

export function findRule(rules: Rule[], id: string): Rule | undefined {
  return flatten(rules).find((f) => f.rule.id === id)?.rule;
}

/** P2 [tool compose]: (r2 + r5 + r6 + r7) -> r8. Adds a top-level rule. */
export function addRule(rubric: Rubric, criterion: string, label: string): Rubric {
  return bump(rubric, [...rubric.rules, { id: newRuleId(), criterion: criterion.trim(), label, children: [] }]);
}

/** P3 [tool compose]: (r8_1 + r11 + r12 + r13) -> r8_2. Adds a refining child under the selected rule. */
export function addChildRule(rubric: Rubric, parentId: string | null, criterion: string, label: string): Rubric {
  const rule: Rule = { id: newRuleId(), criterion: criterion.trim(), label, children: [] };
  if (!parentId) return bump(rubric, [...rubric.rules, rule]);
  return bump(
    rubric,
    mapRules(rubric.rules, (r) => (r.id === parentId ? { ...r, children: [...r.children, rule] } : r)),
  );
}

// ---- P4 [human modify] helpers ----

export function updateRule(rubric: Rubric, id: string, patch: Partial<Pick<Rule, "criterion" | "label">>): Rubric {
  return bump(rubric, mapRules(rubric.rules, (r) => (r.id === id ? { ...r, ...patch } : r)));
}

export function deleteRule(rubric: Rubric, id: string): Rubric {
  return bump(rubric, mapRules(rubric.rules, (r) => (r.id === id ? null : r)));
}

export function moveRule(rubric: Rubric, id: string, delta: -1 | 1): Rubric {
  const moveIn = (rules: Rule[]): Rule[] => {
    const i = rules.findIndex((r) => r.id === id);
    if (i >= 0) {
      const j = i + delta;
      if (j < 0 || j >= rules.length) return rules;
      const copy = [...rules];
      [copy[i], copy[j]] = [copy[j], copy[i]];
      return copy;
    }
    return rules.map((r) => ({ ...r, children: moveIn(r.children) }));
  };
  return bump(rubric, moveIn(rubric.rules));
}

// ---- P3 [tool extract] ----

const STOP = new Set(
  "the a an and or of to in on for is are was it this that with as be by at from not no if when any has have its their about".split(" "),
);
function words(s: string): Set<string> {
  return new Set(
    s
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 2 && !STOP.has(w)),
  );
}

/**
 * P3 [tool extract]: (r8_1 + r2 + r3 + r4) -> r9.
 * The sub-graph of the rubric that bears on this example: rules whose label equals
 * the model's label r4, rules the labeler reported as matched, and rules whose
 * criterion shares at least two content words with the example or rationale r3,
 * kept together with their ancestors so the tree structure survives.
 */
export function extractPath(rubric: Rubric, example: Example, labeling: Labeling): Rule[] {
  const context = words(`${example.text} ${labeling.rationale}`);
  const relevant = (r: Rule) => {
    if (r.label === labeling.label) return true;
    if (labeling.matchedRuleIds.includes(r.id)) return true;
    let shared = 0;
    for (const w of words(r.criterion)) if (context.has(w)) shared++;
    return shared >= 2;
  };
  const prune = (rules: Rule[]): Rule[] => {
    const out: Rule[] = [];
    for (const r of rules) {
      const kids = prune(r.children);
      if (relevant(r) || kids.length) out.push({ ...r, children: kids });
    }
    return out;
  };
  return prune(rubric.rules);
}

/** Text form of a rubric used inside model prompts. */
export function renderRubric(rules: Rule[], depth = 0): string {
  return rules
    .map((r) => {
      const pad = "  ".repeat(depth);
      const head = `${pad}- [${r.id}] IF ${r.criterion} THEN label = ${r.label}`;
      const kids = r.children.length
        ? `\n${pad}  (refinements of ${r.id}, checked when ${r.id} applies:)\n${renderRubric(r.children, depth + 1)}`
        : "";
      return head + kids;
    })
    .join("\n");
}
