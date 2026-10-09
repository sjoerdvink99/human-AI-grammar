// Process 8: hiding a suggestion turns its rules into exclusions in the constraints.
import type { Atom, Constraints, Design } from '../types';

export const DEFAULT_CONSTRAINTS: Constraints = {
  maxChanges: 3,
  suggestions: 6,
  allowed: { transpose: true, axis: true, legend: true, title: true, layout: true, data: true, mark: true, text: true },
  excludedRules: [],
  version: 1,
};

/** P8 · [tool_2 extract]: hidden_suggestion → excluded_rules.
 *  An excluded rule is an atom or a conjunction of atoms joined with " & ".
 *  Atoms that only the hidden suggestion uses are excluded one by one; if every atom is shared
 *  with another visible suggestion, the exact combination is excluded instead. */
export function extractExcludedRules(hidden: Design, others: Design[], constraints: Constraints): Atom[] {
  const fresh = hidden.atoms.filter((a) => !constraints.excludedRules.includes(a));
  if (fresh.length <= 1) return fresh;
  const elsewhere = new Set(others.filter((o) => o.id !== hidden.id).flatMap((o) => o.atoms));
  const distinctive = fresh.filter((a) => !elsewhere.has(a));
  return distinctive.length ? distinctive : [hidden.atoms.join(' & ')];
}

/** P8 · [tool_2 modify]: constraints_n + excluded_rules → constraints_n+1. */
export function addExclusions(constraints: Constraints, excluded: Atom[]): Constraints {
  return {
    ...constraints,
    excludedRules: [...new Set([...constraints.excludedRules, ...excluded])],
    version: constraints.version + 1,
  };
}
