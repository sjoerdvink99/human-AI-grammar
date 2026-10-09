export const VERDICT_COLORS: Record<string, string> = { pass: "#2f9e6e", partial: "#e0a526", fail: "#d6455d" };
const PALETTE = ["#4c6ef5", "#f08c00", "#12b886", "#be4bdb", "#e64980", "#15aabf", "#82c91e", "#868e96"];
export function colorFor(field: string, value: string, domain: string[]): string {
  if (field === "verdict" && VERDICT_COLORS[value]) return VERDICT_COLORS[value];
  const i = domain.indexOf(value);
  return PALETTE[(i < 0 ? 0 : i) % PALETTE.length];
}
