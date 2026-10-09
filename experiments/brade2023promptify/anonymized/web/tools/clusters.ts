// Process 13 tools (compose r37, extract r38 and r39), Process 14 extract (r41, r42), Process 8 compose r25.
import type { ImageRecord, ClusterTerms } from '../../shared/types';

const STOP = new Set(('a an the and or of in on at to with by for from is are its it this that over under into as ' +
  'image shows showing depicts features featuring illustration style background set against which while each ' +
  'their there some small large single two three one simple stylized rendered composition color colors colored ' +
  'scene beneath above below behind near across along against through within soft gentle visible appears').split(' '));

export function tokens(text: string): string[] {
  return text.toLowerCase().replace(/[^a-z\s-]/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w));
}

// tool_1 compose: r32 + r35 + r36 -> r37
export function composeRecords(ids: string[], clusters: Record<string, number>, captions: Record<string, string>, keywords: Record<string, string[]>): ImageRecord[] {
  return ids.map((id) => ({ imageId: id, cluster: clusters[id] ?? 0, caption: captions[id] ?? '', keywords: keywords[id] ?? [] }));
}

function countBy(groups: Map<number, string[]>): ClusterTerms[] {
  return [...groups.entries()].sort((a, b) => a[0] - b[0]).map(([cluster, terms]) => {
    const counts = new Map<string, number>();
    for (const t of terms) counts.set(t, (counts.get(t) ?? 0) + 1);
    return { cluster, terms: [...counts.entries()].map(([term, count]) => ({ term, count })).sort((a, b) => b.count - a.count || a.term.localeCompare(b.term)) };
  });
}

// tool_1 extract: r37 -> r38 (keyword frequencies per cluster) + r39 (caption term frequencies per cluster)
export function extractClusterTerms(records: ImageRecord[]): { keywordTerms: ClusterTerms[]; captionTerms: ClusterTerms[] } {
  const kw = new Map<number, string[]>(), cap = new Map<number, string[]>();
  for (const r of records) {
    if (!kw.has(r.cluster)) { kw.set(r.cluster, []); cap.set(r.cluster, []); }
    kw.get(r.cluster)!.push(...r.keywords);
    cap.get(r.cluster)!.push(...new Set(tokens(r.caption)));
  }
  return { keywordTerms: countBy(kw), captionTerms: countBy(cap) };
}

// tool_1 compose (P8): r24 + r23 -> r25 suggestions not already in the prompt
export function composeSuggestions(prompt: string, keywords: string[], caption: string): string[] {
  const p = prompt.toLowerCase();
  const fromKw = keywords.filter((k) => !p.includes(k.toLowerCase()));
  const fromCap = [...new Set(tokens(caption))].filter((w) => !p.includes(w)).slice(0, 8);
  return [...new Set([...fromKw, ...fromCap])];
}
