// Deterministic tools from process 3 (also reused in process 4).
import type { DependencyGraph, Step, StepObjects, TranscriptSegment, TutorialObject } from './types.ts';

const norm = (s: string) =>
  ' ' +
  s
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map(singular)
    .join(' ') +
  ' ';

function singular(w: string): string {
  if (w.length > 4 && w.endsWith('ies')) return w.slice(0, -3) + 'y';
  if (w.length > 4 && /(ches|shes|sses|xes)$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

/** [tool_1 match]: steps_1* + objects_1* -> step_objects_1*.
 *  An object belongs to a step when its name (or its head noun) occurs in the step's title, description,
 *  or the transcript spoken during the step. */
export function matchStepObjects(
  steps: Step[],
  objects: TutorialObject[],
  transcript: TranscriptSegment[] = [],
): StepObjects[] {
  return steps.map((step) => {
    const spoken = transcript
      .filter((s) => s.end > step.start && s.start < step.end)
      .map((s) => s.text)
      .join(' ');
    const hay = norm(`${step.title} ${step.description} ${spoken}`);
    const objectIds = objects
      .filter((o) => {
        const full = norm(o.name);
        if (full.trim() && hay.includes(full)) return true;
        const words = full.trim().split(' ');
        const head = words[words.length - 1];
        return words.length > 1 && head.length >= 4 && hay.includes(` ${head} `);
      })
      .map((o) => o.id);
    return { stepId: step.id, objectIds };
  });
}

/** [tool_2 compose]: step_objects* -> dependencies (graph).
 *  Step B depends on step A when A is the latest earlier step that used an object B also uses. */
export function composeDependencies(steps: Step[], stepObjects: StepObjects[]): DependencyGraph {
  const ordered = [...steps].sort((a, b) => a.start - b.start);
  const byStep = new Map(stepObjects.map((so) => [so.stepId, so.objectIds]));
  const lastUse = new Map<string, string>(); // objectId -> stepId
  const edges = new Map<string, { from: string; to: string; objects: string[] }>();
  for (const step of ordered) {
    for (const obj of byStep.get(step.id) ?? []) {
      const prev = lastUse.get(obj);
      if (prev && prev !== step.id) {
        const key = `${prev}->${step.id}`;
        const e = edges.get(key) ?? { from: prev, to: step.id, objects: [] };
        if (!e.objects.includes(obj)) e.objects.push(obj);
        edges.set(key, e);
      }
      lastUse.set(obj, step.id);
    }
  }
  return { nodes: ordered.map((s) => s.id), edges: [...edges.values()] };
}
