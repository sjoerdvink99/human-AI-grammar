import { classify, type ArchetypeKey } from "../grammar/archetypes";
import type { SystemEntry } from "./types";

export const embeddingModel = { id: "Xenova/all-MiniLM-L6-v2", dtype: "q8", dimensions: 384 } as const;

export interface EmbeddingPoint {
  key: string;
  x: number;
  y: number;
}

export interface NeighborAgreement {
  neighbors: number;
  observed: number;
  chance: number;
}

export interface EmbeddingMap {
  model: string;
  fingerprint: string;
  agreement: NeighborAgreement;
  points: EmbeddingPoint[];
}

export interface Passage {
  key: string;
  text: string;
}

interface PassageSource {
  paper: { citationKey: string };
  processes: { name?: string | null; description: string }[];
}

export interface PlacedProcess {
  key: string;
  x: number;
  y: number;
  entry: SystemEntry;
  processId: number;
  order: number;
  name: string;
  archetype: ArchetypeKey;
}

export const passageKey = (citationKey: string, order: number) => `${citationKey}#${order}`;

export const passageText = ({ name, description }: { name?: string | null; description: string }) =>
  name ? `${name}. ${description}` : description;

export function corpusPassages(systems: PassageSource[]): Passage[] {
  return systems.flatMap((system) =>
    system.processes.map((process, order) => ({ key: passageKey(system.paper.citationKey, order), text: passageText(process) })),
  );
}

export function fingerprint(passages: Passage[]): string {
  let first = 0xdeadbeef;
  let second = 0x41c6ce57;
  for (const character of passages.map(({ key, text }) => `${embeddingModel.id}\u0000${key}\u0000${text}`).join("\u0001")) {
    const code = character.codePointAt(0)!;
    first = Math.imul(first ^ code, 2654435761);
    second = Math.imul(second ^ code, 1597334677);
  }
  first = Math.imul(first ^ (first >>> 16), 2246822507) ^ Math.imul(second ^ (second >>> 13), 3266489909);
  second = Math.imul(second ^ (second >>> 16), 2246822507) ^ Math.imul(first ^ (first >>> 13), 3266489909);
  return [second >>> 0, first >>> 0].map((part) => part.toString(16).padStart(8, "0")).join("");
}

export function normalizeLayout(coordinates: number[][]): [number, number][] {
  const extent = (axis: 0 | 1) => {
    const values = coordinates.map((point) => point[axis]);
    return [Math.min(...values), Math.max(...values)] as const;
  };
  const [[minX, maxX], [minY, maxY]] = [extent(0), extent(1)];
  const span = Math.max(maxX - minX, maxY - minY) || 1;
  const offsetX = (span - (maxX - minX)) / 2;
  const offsetY = (span - (maxY - minY)) / 2;
  const round = (value: number) => Math.round(value * 1e4) / 1e4;
  return coordinates.map(([x, y]) => [round((x - minX + offsetX) / span), round((y - minY + offsetY) / span)]);
}

export function quantize(vectors: number[][]): Int8Array {
  return Int8Array.from(vectors.flat(), (value) => Math.max(-127, Math.min(127, Math.round(value * 127))));
}

export interface Neighbor {
  index: number;
  score: number;
}

export function nearest(query: ArrayLike<number>, vectors: Int8Array, limit: number): Neighbor[] {
  const dimensions = query.length;
  const count = Math.floor(vectors.length / dimensions);
  const scores = Array.from({ length: count }, (_, index) => {
    let dot = 0;
    let norm = 0;
    for (let offset = 0; offset < dimensions; offset++) {
      const value = vectors[index * dimensions + offset];
      dot += value * query[offset];
      norm += value * value;
    }
    return { index, score: norm ? dot / Math.sqrt(norm) : 0 };
  });
  return scores.sort((a, b) => b.score - a.score).slice(0, limit);
}

const dot = (a: number[], b: number[]) => a.reduce((sum, value, index) => sum + value * b[index], 0);

export function neighborAgreement(vectors: number[][], labels: string[], groups: number[], neighbors: number): NeighborAgreement {
  const observed = vectors.map((vector, index) => {
    const closest = vectors
      .flatMap((other, otherIndex) => (groups[otherIndex] === groups[index] ? [] : [{ otherIndex, score: dot(vector, other) }]))
      .sort((a, b) => b.score - a.score)
      .slice(0, neighbors);
    return closest.filter(({ otherIndex }) => labels[otherIndex] === labels[index]).length / Math.max(1, closest.length);
  });
  const frequency = new Map<string, number>();
  for (const label of labels) frequency.set(label, (frequency.get(label) ?? 0) + 1);
  const round = (value: number) => Math.round(value * 1e3) / 1e3;
  return {
    neighbors,
    observed: round(observed.reduce((sum, value) => sum + value, 0) / Math.max(1, labels.length)),
    chance: round([...frequency.values()].reduce((sum, count) => sum + (count / labels.length) ** 2, 0)),
  };
}

export function placeProcesses(entries: SystemEntry[], map: EmbeddingMap): PlacedProcess[] {
  const positions = new Map(map.points.map((point) => [point.key, point]));
  return entries.flatMap((entry) =>
    entry.processes.flatMap((process) => {
      const key = passageKey(entry.paper.citationKey, process.order);
      const position = positions.get(key);
      if (!position || !process.result.ok) return [];
      return [
        {
          key,
          x: position.x,
          y: position.y,
          entry,
          processId: process.id,
          order: process.order,
          name: process.name ?? `Process ${process.order + 1}`,
          archetype: classify(process.result.process),
        },
      ];
    }),
  );
}
