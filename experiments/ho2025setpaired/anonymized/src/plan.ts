// Deterministic tool steps on the session plan (r15).
import type { PlanSlot, Question, ReadingMode, SessionPlan } from './types';

/** P5 [tool_1 assign]: r9* + r14 → r15. Every question gets a slot after its page, in page order. */
export function assignPlan(mode: ReadingMode, questions: Question[]): SessionPlan {
  const slots: PlanSlot[] = [...questions]
    .sort((a, b) => a.page - b.page)
    .map((q) => ({ questionId: q.id, page: q.page, enabled: true }));
  return { mode, slots };
}

/**
 * P7/P8 [tool_1 select]: r9* + r15 (+ r20) → r16 / r21.
 * Returns the index of the next enabled slot whose question still exists, starting at `from`.
 * Slots are visited in page order (stable by plan order within a page).
 */
export function selectNextSlot(plan: SessionPlan, questions: Question[], from: number): number | null {
  const order = orderedSlots(plan);
  for (let i = Math.max(0, from); i < order.length; i++) {
    const s = order[i];
    if (s.enabled && questions.some((q) => q.id === s.questionId)) return i;
  }
  return null;
}

/** Slots sorted by page, keeping the parent's ordering within a page. */
export function orderedSlots(plan: SessionPlan): PlanSlot[] {
  return plan.slots.map((s, i) => ({ s, i })).sort((a, b) => a.s.page - b.s.page || a.i - b.i).map((x) => x.s);
}

/** P7 loop step: given the child's answer r20, pick the next slot index (repeat on "again"). */
export function advanceAfterAnswer(
  plan: SessionPlan, questions: Question[], current: number, answer: { kind: 'choice' } | { kind: 'again' },
): number | null {
  if (answer.kind === 'again') return current;
  return selectNextSlot(plan, questions, current + 1);
}

/** True when the plan no longer matches the question set (questions were regenerated or edited away). */
export function planIsStale(plan: SessionPlan, questions: Question[]): boolean {
  const ids = new Set(questions.map((q) => q.id));
  return plan.slots.some((s) => !ids.has(s.questionId)) || questions.some((q) => !plan.slots.some((s) => s.questionId === q.id));
}
