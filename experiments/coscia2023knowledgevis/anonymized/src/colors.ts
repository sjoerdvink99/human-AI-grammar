import type { Agreement } from "../shared/types";

const PALETTE = ["#4e79a7", "#f28e2b", "#59a14f", "#b07aa1", "#edc948", "#76b7b2", "#ff9da7", "#9c755f", "#bab0ac", "#e15759"];

export function labelColor(label: string, labels: string[]): string {
  if (label === "(failed)") return "#555";
  const i = labels.indexOf(label);
  return PALETTE[(i < 0 ? labels.length : i) % PALETTE.length];
}

export const AGREEMENT_COLORS: Record<Agreement, string> = {
  agree: "#59a14f",
  disagree: "#e15759",
  "no reference": "#9aa5b1",
  failed: "#444",
};
