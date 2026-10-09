import { archetypeKeys, classify, turns, type ArchetypeKey, type Turn } from "../grammar/archetypes";
import type { SystemEntry } from "../systems/types";
import { parsedProcesses, type ProcessRef } from "./structure";

export interface TurnShape {
  turns: Turn[];
  count: number;
}

export interface ArchetypeGroup {
  key: ArchetypeKey;
  refs: ProcessRef[];
  systems: number;
  shapes: TurnShape[];
}

export interface ArchetypeSummary {
  total: number;
  groups: ArchetypeGroup[];
}

export function archetypeSummary(entries: SystemEntry[]): ArchetypeSummary {
  const groups = new Map(archetypeKeys.map((key) => [key, { refs: [] as ProcessRef[], systemIds: new Set<number>(), shapes: new Map<string, TurnShape>() }]));
  const processes = parsedProcesses(entries);
  for (const { systemId, processId, process } of processes) {
    const group = groups.get(classify(process))!;
    const sequence = turns(process.transforms);
    const key = sequence.join(" ");
    const shape = group.shapes.get(key);
    if (shape) shape.count += 1;
    else group.shapes.set(key, { turns: sequence, count: 1 });
    group.refs.push({ systemId, processId });
    group.systemIds.add(systemId);
  }
  return {
    total: processes.length,
    groups: archetypeKeys.map((key) => {
      const { refs, systemIds, shapes } = groups.get(key)!;
      return { key, refs, systems: systemIds.size, shapes: [...shapes.values()].sort((a, b) => b.count - a.count || a.turns.length - b.turns.length) };
    }),
  };
}
