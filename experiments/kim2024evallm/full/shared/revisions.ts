import type { Criterion, RevisionSuggestion } from './types';

export const newCriterionId = () => `crit-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

/** Process 7, human modify: apply selected_revisions to the criteria set. */
export function applyRevisions(criteria: Criterion[], revisions: RevisionSuggestion[]): Criterion[] {
  let next = criteria.slice();
  for (const r of revisions) {
    const targets = r.targetIds.filter((id) => next.some((c) => c.id === id));
    if (!targets.length) continue;
    const at = next.findIndex((c) => c.id === targets[0]);
    const replacement = r.proposed.map((p, i) => ({
      id: r.kind === 'refine' && i === 0 ? targets[0] : newCriterionId(),
      name: p.name,
      description: p.description,
    }));
    next = next.filter((c) => !targets.includes(c.id));
    next.splice(Math.min(at, next.length), 0, ...replacement);
  }
  return next;
}

