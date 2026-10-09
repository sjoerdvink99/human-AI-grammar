// Process 8: [tool_2 extract] transformations unique to a hidden suggestion,
// then [tool_2 modify] the constraints so later searches exclude them.
import type { Constraints, ExcludedEntry, Suggestion } from '../types';
import { atomName, describeAtom } from '../grammar/translate';

export function extractUniqueRules(hidden: Suggestion, others: Suggestion[]): ExcludedEntry {
  const otherAtoms = new Set(others.filter((o) => o.id !== hidden.id).flatMap((o) => o.atoms));
  const unique = hidden.atoms.filter((a) => !otherAtoms.has(a));
  // If nothing is unique, exclude the exact combination instead.
  const atoms = unique.length ? unique : hidden.atoms;
  const kind: ExcludedEntry['kind'] = unique.length ? 'single' : 'combination';
  return {
    id: `x${Date.now().toString(36)}`,
    atoms,
    kind,
    label: hidden.atoms.map(describeAtom).join(' + '),
    rules: hidden.rules.filter((r) => r.atom && atoms.some((a) => atomName(a) === r.atom)),
    at: Date.now(),
  };
}

export const addExclusion = (c: Constraints, e: ExcludedEntry): Constraints => ({ ...c, excluded: [...c.excluded, e] });
export const removeExclusion = (c: Constraints, id: string): Constraints => ({
  ...c,
  excluded: c.excluded.filter((e) => e.id !== id),
});
