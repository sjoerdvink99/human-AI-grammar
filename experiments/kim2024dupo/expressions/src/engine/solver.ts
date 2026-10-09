// tool_3 execute: enumerates the answer sets of a search program.
import type { Atom, SearchProgram } from '../types';

export const MAX_ANSWERS = 20000;

/** [tool_3 execute]: search program → candidate atom sets (answer sets). */
export function solve(p: SearchProgram): Atom[][] {
  const out: Atom[][] = [];
  const excluded = p.excluded.map((e) => e.split(' & '));
  const baseByGroup = new Map<string, Atom | null>();
  for (const g of p.groups) baseByGroup.set(g.name, g.atoms.find((a) => p.base.includes(a)) ?? null);

  const ok = (set: Atom[]) => {
    if (set.length < p.minChanges || set.length > p.maxChanges) return false;
    if (excluded.some((combo) => combo.every((a) => set.includes(a)))) return false;
    for (const [a, b] of p.conflicts) if (set.includes(a) && set.includes(b)) return false;
    return true;
  };

  const rec = (i: number, chosen: Atom[], differs: number) => {
    if (out.length >= MAX_ANSWERS) return;
    if (p.distance !== undefined && differs > p.distance) return;
    if (p.distance === undefined && chosen.length > p.maxChanges) return;
    if (i === p.groups.length) {
      if (p.distance !== undefined && differs !== p.distance) return;
      if (ok(chosen)) out.push([...chosen]);
      return;
    }
    const g = p.groups[i];
    const baseAtom = baseByGroup.get(g.name) ?? null;
    for (const opt of [null, ...g.atoms]) {
      const d = differs + (opt === baseAtom ? 0 : 1);
      rec(i + 1, opt ? [...chosen, opt] : chosen, d);
    }
  };
  rec(0, [], 0);
  return out;
}

export function formatAnswer(atoms: Atom[]): string {
  return atoms.length ? atoms.map((a) => `choose(${a})`).join(' ') : '(empty)';
}
