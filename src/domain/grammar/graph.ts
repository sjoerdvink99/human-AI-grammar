import { loops } from "../grammar/features";
import type { Process, Representation, Transform } from "../grammar/types";

export interface GraphNode {
  key: string;
  representation: Representation;
  column: number;
  row: number;
  carried?: boolean;
  through?: boolean;
}

export interface GraphStep {
  transform: Transform;
  column: number;
  inputs: string[];
  outputs: string[];
  back?: number;
}

export interface ProcessGraph {
  nodes: GraphNode[];
  steps: GraphStep[];
  columns: number;
  rows: number;
}

export const nodeKey = (id: string, column: number) => `${id}@${column}`;

const baseName = (id: string) => /^(.*[^_])_[^_]+$/.exec(id)?.[1] ?? id;

const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

const nearest = (target: number, taken: Set<number>) =>
  Array.from({ length: taken.size + Math.ceil(target) + 1 }, (_, row) => row)
    .filter((row) => !taken.has(row))
    .sort((a, b) => Math.abs(a - target) - Math.abs(b - target) || a - b)[0];

export function processGraph(process: Process): ProcessGraph {
  const ids = (index: number) => process.states[index]?.representations.map(({ id }) => id) ?? [];
  const returns = new Map(loops(process).map(({ step, to }) => [step, to]));
  const columns = process.states.length - (returns.has(process.transforms.length - 1) ? 1 : 0);

  const reads = (index: number) => {
    const [before, current, after] = [ids(index - 1), ids(index), ids(index + 1)];
    const read = current.filter((id) => index === 0 || !before.includes(id) || !after.includes(id));
    return read.length ? read : current;
  };
  const produces = (index: number) => {
    const [current, after] = [ids(index), ids(index + 1)];
    const made = after.filter((id) => !current.includes(id));
    return made.length ? made : after;
  };

  const steps = process.transforms.map((transform, index): GraphStep => {
    const back = returns.get(index);
    return {
      transform,
      column: index,
      inputs: reads(index).map((id) => nodeKey(id, index)),
      outputs: back === undefined ? produces(index).map((id) => nodeKey(id, index + 1)) : [],
      ...(back !== undefined ? { back } : {}),
    };
  });

  const used = new Set(steps.flatMap((step) => [...step.inputs, ...step.outputs]));
  const targets = new Set(steps.flatMap((step) => (step.back === undefined ? [] : [step.back])));

  const nodes: GraphNode[] = [];
  const rowOf = new Map<string, number>();
  for (let column = 0; column < columns; column++) {
    const previous = column > 0 ? ids(column - 1) : [];
    const current = ids(column);
    const carried = (id: string) => previous.includes(id);
    const shown = (id: string) => !carried(id) || used.has(nodeKey(id, column)) || targets.has(column) || column === columns - 1;

    const sources = column > 0 ? reads(column - 1).map((id) => rowOf.get(id)!) : [];
    const target = sources.length ? mean(sources) : 0;
    const taken = new Set(current.filter(carried).map((id) => rowOf.get(id)!));
    const free = (row: number | undefined): row is number => row !== undefined && !taken.has(row);
    const introduced = current.filter((id) => !carried(id));
    const settled = new Set<string>();
    const place = (id: string, row: number) => {
      taken.add(row);
      rowOf.set(id, row);
      settled.add(id);
    };
    for (const id of introduced) {
      const replaced = previous.find((other) => baseName(other) === baseName(id) && !current.includes(other));
      const row = [rowOf.get(id), rowOf.get(replaced ?? "")].find(free);
      if (row !== undefined) place(id, row);
    }
    for (const id of introduced) if (!settled.has(id)) place(id, nearest(target, taken));

    for (const representation of process.states[column].representations) {
      const { id } = representation;
      nodes.push({
        key: nodeKey(id, column),
        representation,
        column,
        row: rowOf.get(id)!,
        ...(carried(id) ? { carried: true } : {}),
        ...(shown(id) ? {} : { through: true }),
      });
    }
  }

  return { nodes, steps, columns, rows: Math.max(...nodes.map((node) => node.row)) + 1 };
}

export function representationPlaces(graphs: { place: string; graph: ProcessGraph }[]): Record<string, string[]> {
  const places: Record<string, string[]> = {};
  for (const { place, graph } of graphs) {
    for (const node of graph.nodes) {
      const found = (places[node.representation.id] ??= []);
      if (!found.includes(place)) found.push(place);
    }
  }
  return places;
}
