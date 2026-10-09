import type { ActorKind, Process, Representation, State, Transform } from "./types";

export function formatType({ role, medium }: Representation): string {
  return `${role} ${medium}`;
}

export function formatRepresentation({ id, role, medium }: Representation): string {
  return `(${id}: ${role} ${medium})`;
}

export function formatState(state: State): string {
  return state.representations.map(formatRepresentation).join(" + ");
}

export function formatActor(transform: Transform): string {
  return transform.actorInstance ?? transform.actor;
}

export function formatTransform(transform: Transform): string {
  return `[${formatActor(transform)} ${transform.operation}]`;
}

export function formatProcess(process: Process, separator = "\n"): string {
  const lines = [formatState(process.states[0])];
  process.transforms.forEach((transform, index) => {
    lines.push(`-> ${formatTransform(transform)}`, `-> ${formatState(process.states[index + 1])}`);
  });
  return lines.join(separator);
}

export interface NotationLine {
  text: string;
  actor?: ActorKind;
}

export function notationLines(process: Process): NotationLine[] {
  const introduced = new Set<string>();
  const stateLine = (state: State): NotationLine => {
    const text = state.representations.map((item) => (introduced.has(item.id) ? `(${item.id})` : formatRepresentation(item))).join(" + ");
    state.representations.forEach(({ id }) => introduced.add(id));
    return { text };
  };
  return process.states.flatMap((state, index) => {
    const transform = process.transforms[index - 1];
    return transform ? [{ text: formatTransform(transform), actor: transform.actor }, stateLine(state)] : [stateLine(state)];
  });
}
