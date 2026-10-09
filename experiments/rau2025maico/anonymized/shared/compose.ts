// P4 [tool compose] r3_2 -> r19: originals plus one-point crossover children.
// A child takes the first half of variant A's entry-function body and the second half of B's.
import type { Variant } from './types.ts';
import { entryBody, tryParse } from './js.ts';

export function composeVariants(variants: Variant[], maxChildren = 40): Variant[] {
  const usable = variants.filter((v) => !v.parseError);
  const out: Variant[] = usable.map((v) => ({ ...v }));
  const seen = new Set(out.map((v) => v.code.replace(/\s+/g, '')));
  const bodies = usable.map((v) => entryBody(v.code));
  let n = 0;
  for (let i = 0; i < usable.length && n < maxChildren; i++) {
    for (let j = 0; j < usable.length && n < maxChildren; j++) {
      if (i === j) continue;
      const A = bodies[i];
      const B = bodies[j];
      if (!A || !B || A.stmts.length < 2 || B.stmts.length < 2) continue;
      const cutA = Math.ceil(A.stmts.length / 2);
      const cutB = Math.ceil(B.stmts.length / 2);
      const stmts = [...A.stmts.slice(0, cutA), ...B.stmts.slice(cutB)].map((s) => '  ' + s.text);
      const code = `${A.header}\n${stmts.join('\n')}\n${A.footer}`;
      const key = code.replace(/\s+/g, '');
      if (seen.has(key) || tryParse(code).error) continue;
      seen.add(key);
      n++;
      out.push({ id: `x${n}(${usable[i].id}|${usable[j].id})`, code, round: usable[i].round, origin: 'crossover', parents: [usable[i].id, usable[j].id] });
    }
  }
  return out;
}
