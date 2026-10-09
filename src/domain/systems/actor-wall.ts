import { actorKinds, type ActorKind, type Process } from "../grammar/types";

export interface WallOptions {
  width: number;
  cell: number;
  cellGap: number;
  processGap: number;
  rowGap: number;
}

export interface ActorWall {
  width: number;
  height: number;
  paths: Record<ActorKind, string>;
  counts: Record<ActorKind, number>;
}

const share = (actors: ActorKind[], kind: ActorKind) => actors.filter((actor) => actor === kind).length / actors.length;

export function actorWall(processes: Process[], { width, cell, cellGap, processGap, rowGap }: WallOptions): ActorWall {
  const sequences = processes
    .map(({ transforms }) => transforms.map(({ actor }) => actor))
    .sort((a, b) => share(b, "human") - share(a, "human") || share(b, "model") - share(a, "model"));
  const cells: Record<ActorKind, string[]> = { human: [], model: [], tool: [] };
  const step = cell + cellGap;
  let x = 0;
  let y = 0;
  for (const sequence of sequences) {
    const length = sequence.length * step - cellGap;
    if (x > 0 && x + length > width) {
      x = 0;
      y += cell + rowGap;
    }
    sequence.forEach((actor, index) => cells[actor].push(`M${x + index * step} ${y}h${cell}v${cell}h-${cell}z`));
    x += length + processGap;
  }
  const perActor = <T>(read: (kind: ActorKind) => T) => Object.fromEntries(actorKinds.map((kind) => [kind, read(kind)])) as Record<ActorKind, T>;
  return {
    width,
    height: y + cell,
    paths: perActor((kind) => cells[kind].join("")),
    counts: perActor((kind) => cells[kind].length),
  };
}
