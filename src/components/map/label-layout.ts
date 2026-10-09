export interface Label {
  x: number;
  y: number;
  width: number;
}

export const labelHeight = 15;

const characterWidth = 6.4;

export const labelWidth = (text: string) => text.length * characterWidth + 8;

const overlaps = (a: Label, b: Label) => Math.abs(a.x - b.x) < (a.width + b.width) / 2 && Math.abs(a.y - b.y) < labelHeight;

export function spreadLabels(labels: Label[]): Label[] {
  const placed: Label[] = [];
  for (const label of labels) {
    const offsets = Array.from({ length: 12 }, (_, step) => (step % 2 ? 1 : -1) * Math.ceil(step / 2) * labelHeight);
    const offset = offsets.find((shift) => !placed.some((other) => overlaps({ ...label, y: label.y + shift }, other))) ?? 0;
    placed.push({ ...label, y: label.y + offset });
  }
  return placed;
}
