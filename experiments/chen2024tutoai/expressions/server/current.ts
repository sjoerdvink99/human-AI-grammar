// The current (latest) version of each representation. Shared by the server and the client.
import type { DependencyGraph, ObjectRegion, Project, Step, StepObjects, TutorialObject } from './types.ts';

export interface Current {
  steps: Step[]; // steps_2 ?? steps_1
  objects: TutorialObject[]; // objects_2 ?? objects_1
  stepObjects: StepObjects[]; // step_objects_2 ?? step_objects_1
  regions: ObjectRegion[]; // object_regions_2 ?? object_regions_1
  dependencies: DependencyGraph; // dependencies_3 ?? dependencies_2 ?? dependencies_1
  dependenciesVersion: 1 | 2 | 3;
}

export function current(p: Project): Current {
  const steps = [...(p.steps_2 ?? p.steps_1 ?? [])].sort((a, b) => a.start - b.start);
  const objects = p.objects_2 ?? p.objects_1 ?? [];
  const objectIds = new Set(objects.map((o) => o.id));
  const stepIds = new Set(steps.map((s) => s.id));
  const rawSO = p.step_objects_2 ?? p.step_objects_1 ?? [];
  const stepObjects = steps.map((s) => ({
    stepId: s.id,
    objectIds: (rawSO.find((so) => so.stepId === s.id)?.objectIds ?? []).filter((o) => objectIds.has(o)),
  }));
  const regions = (p.object_regions_2 ?? p.object_regions_1 ?? []).filter((r) => objectIds.has(r.objectId));
  const version: 1 | 2 | 3 = p.dependencies_3 ? 3 : p.dependencies_2 ? 2 : 1;
  const g = p.dependencies_3 ?? p.dependencies_2 ?? p.dependencies_1 ?? { nodes: [], edges: [] };
  const dependencies: DependencyGraph = {
    nodes: steps.map((s) => s.id),
    edges: g.edges.filter((e) => stepIds.has(e.from) && stepIds.has(e.to)),
  };
  return { steps, objects, stepObjects, regions, dependencies, dependenciesVersion: version };
}
