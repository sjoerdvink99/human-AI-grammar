// tool_1: string matching tool. P3.1 [tool_1 match]: steps + objects -> step_objects
import type { Step, StepObjects, TutorialObject } from '../types';

export function stem(w: string): string {
  w = w.toLowerCase();
  if (w.length > 4 && w.endsWith('ies')) return w.slice(0, -3) + 'y';
  if (w.length > 4 && /(ches|shes|xes|ses|oes)$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

export const tokens = (text: string) => (text.toLowerCase().match(/[a-z0-9]+/g) || []).map(stem);

function containsSeq(hay: string[], needle: string[]) {
  outer: for (let i = 0; i + needle.length <= hay.length; i++) {
    for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer;
    return true;
  }
  return false;
}

/**
 * Does `text` mention object `name`? Full phrase match first; otherwise the
 * head noun (last word) unless another object with the same head noun is
 * matched by its full phrase.
 */
export function mentions(text: string, name: string, allNames: string[] = []): boolean {
  const hay = tokens(text);
  const needle = tokens(name);
  if (!needle.length) return false;
  if (containsSeq(hay, needle)) return true;
  if (needle.length === 1) return false;
  const head = needle[needle.length - 1];
  if (!hay.includes(head)) return false;
  const rival = allNames.some((n) => {
    if (n === name) return false;
    const t = tokens(n);
    return t[t.length - 1] === head && containsSeq(hay, t);
  });
  return !rival;
}

export function matchStepObjects(steps: Step[], objects: TutorialObject[]): StepObjects[] {
  const names = objects.map((o) => o.name);
  return steps.map((s) => ({
    stepId: s.id,
    objectIds: objects.filter((o) => mentions(s.description, o.name, names)).map((o) => o.id),
  }));
}
