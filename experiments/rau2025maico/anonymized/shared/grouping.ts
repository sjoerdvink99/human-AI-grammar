// P3 [tool assign] r3_2 + r5 + r13 -> r14 and [tool extract] r16 -> r17.
import type { GroupSpec, GroupStat, MatchTable, NumericFeature, Variant } from './types.ts';
import { NUMERIC_FEATURES } from './types.ts';
import { simMatrix } from './similarity.ts';
import { featuresOf } from './features.ts';

export function assignGroups(variants: Variant[], table: MatchTable, spec: GroupSpec): Record<string, string> {
  const ids = variants.map((v) => v.id);
  const S = simMatrix(ids, table);
  const labels: Record<string, string> = {};
  if (spec.method === 'threshold') {
    // connected components of the graph sim >= threshold
    const parent = ids.map((_, i) => i);
    const find = (x: number): number => (parent[x] === x ? x : (parent[x] = find(parent[x])));
    for (let i = 0; i < ids.length; i++)
      for (let j = i + 1; j < ids.length; j++) if (S[i][j] >= spec.threshold) parent[find(i)] = find(j);
    const names = new Map<number, string>();
    ids.forEach((id, i) => {
      const r = find(i);
      if (!names.has(r)) names.set(r, `G${names.size + 1}`);
      labels[id] = names.get(r)!;
    });
  } else if (spec.method === 'medoids') {
    const k = Math.max(1, Math.min(spec.k, ids.length));
    // greedy farthest-point initialisation, then a few PAM-style swaps
    let medoids = [0];
    while (medoids.length < k) {
      let best = -1;
      let bestD = -1;
      ids.forEach((_, i) => {
        const d = Math.min(...medoids.map((m) => 1 - S[i][m]));
        if (!medoids.includes(i) && d > bestD) (bestD = d), (best = i);
      });
      medoids.push(best);
    }
    const assign = () => ids.map((_, i) => medoids.reduce((b, m, c) => (S[i][m] > S[i][medoids[b]] ? c : b), 0));
    for (let it = 0; it < 10; it++) {
      const a = assign();
      const next = medoids.map((_, c) => {
        const members = ids.map((_, i) => i).filter((i) => a[i] === c);
        return members.reduce((best, i) => (members.reduce((s, j) => s + S[i][j], 0) > members.reduce((s, j) => s + S[best][j], 0) ? i : best), members[0] ?? medoids[c]);
      });
      if (next.every((m, c) => m === medoids[c])) break;
      medoids = next;
    }
    const a = assign();
    ids.forEach((id, i) => (labels[id] = `C${a[i] + 1}`));
  } else {
    for (const v of variants) {
      const f = featuresOf(v);
      labels[v.id] =
        spec.feature === 'usesRegex' ? (f.usesRegex ? 'regex' : 'no regex') : spec.feature === 'loops' ? `${f.loops} loop${f.loops === 1 ? '' : 's'}` : f.calls.slice(0, 4).join('+') || '(no calls)';
    }
  }
  return labels;
}

export function groupStats(variants: Variant[], labels: Record<string, string>, picked: string[], simToSeed: Record<string, number>): GroupStat[] {
  return picked.map((g) => {
    const members = variants.filter((v) => labels[v.id] === g);
    const rows = members.map((v) => ({ ...featuresOf(v), simToSeed: simToSeed[v.id] ?? 0 }));
    const means = {} as Record<NumericFeature, number>;
    for (const f of NUMERIC_FEATURES) means[f] = rows.length ? rows.reduce((s, r) => s + (r[f] as number), 0) / rows.length : 0;
    return { group: g, size: members.length, means };
  });
}
