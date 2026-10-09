// P1 [tool modify] r3_1 -> r3_2: clean up raw model output into a usable variant collection.
import type { Variant } from './types.ts';
import { entryName, tryParse } from './js.ts';

export function stripFences(code: string): string {
  const m = code.match(/```(?:[a-zA-Z]*)\n([\s\S]*?)```/);
  return (m ? m[1] : code).replace(/\r\n/g, '\n').replace(/[ \t]+$/gm, '').trim();
}

/**
 * - strips markdown fences and trailing whitespace
 * - checks that each variant parses and defines the seed's entry function
 * - removes duplicates (whitespace-insensitive) and the seed itself
 * - assigns stable ids `r<round>.<n>`
 */
export function normalizeVariants(raw: string[], seedCode: string, round: number): Variant[] {
  const seedEntry = entryName(seedCode);
  const seen = new Set<string>([seedCode.replace(/\s+/g, '')]);
  const out: Variant[] = [];
  for (const r of raw) {
    const code = stripFences(r);
    const key = code.replace(/\s+/g, '');
    if (!code || seen.has(key)) continue;
    seen.add(key);
    const { error } = tryParse(code);
    let parseError = error;
    if (!parseError && seedEntry && entryName(code) !== seedEntry) {
      parseError = `does not define ${seedEntry}() as its first function`;
    }
    out.push({ id: `r${round}.${out.length + 1}`, code, round, origin: 'model', parseError });
  }
  return out;
}
