// process 3, tool_2 select: filter -> filtered_sentences (indices into dataset)
import type { Filter } from './types';

export function applyFilter(dataset: string[], clusterIds: number[], f: Filter): Set<number> | null {
  const hasText = f.text.trim() !== '';
  if (!hasText && f.clusters.length === 0) return null;
  let test: (s: string) => boolean = () => true;
  if (hasText) {
    if (f.regex) {
      let re: RegExp;
      try { re = new RegExp(f.text, 'i'); } catch { return new Set(); }
      test = (s) => re.test(s);
    } else {
      const needle = f.text.toLowerCase();
      test = (s) => s.toLowerCase().includes(needle);
    }
  }
  const out = new Set<number>();
  dataset.forEach((s, i) => {
    if (f.clusters.length && !f.clusters.includes(clusterIds[i])) return;
    if (test(s)) out.add(i);
  });
  return out;
}
