/** Number formatting used by every template, and a faithfulness check for model output. */

export function fmt(n: number, digits = 2): string {
  if (!Number.isFinite(n)) return String(n);
  const abs = Math.abs(n);
  const d = abs >= 100 ? 0 : abs >= 10 ? 1 : digits;
  return n.toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: 0 });
}

export function pct(n: number): string {
  return fmt(n, 1);
}

/** numeric tokens in a text, normalised (thousand separators removed, sign dropped) */
export function numbersIn(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/\d[\d,]*(?:\.\d+)?/g)) {
    let t = m[0].replace(/,(?=\d{3}\b)/g, '').replace(/,+$/, '');
    if (t.includes('.')) t = t.replace(/0+$/, '').replace(/\.$/, '');
    out.push(t);
  }
  return out;
}

/**
 * Returns numbers in `output` that do not appear in any of the `sources`.
 * Used to validate that the model only rephrased facts and did not invent values.
 */
export function unsupportedNumbers(output: string, sources: string[]): string[] {
  const allowed = new Set(sources.flatMap(numbersIn));
  return [...new Set(numbersIn(output))].filter((n) => !allowed.has(n));
}
