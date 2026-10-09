// Deterministic tool steps: tool_1 execute (retrieval), tool_2 evaluate and tool_2 select.
import type { IdeaScore, IdeaVector, Source } from '../shared/types.ts';
import { OFFLINE_CORPUS } from './corpus.ts';

// P1 [tool_1 execute]: r1 + r2 → r3*
// The query (r1) drives retrieval; the brief (r2) is carried forward unchanged for the next step.
export async function searchSources(query: string, limit = 12): Promise<Source[]> {
  const q = query.trim();
  if (!q) return [];
  try {
    const url = new URL('https://en.wikipedia.org/w/api.php');
    url.search = new URLSearchParams({
      action: 'query',
      generator: 'search',
      gsrsearch: q,
      gsrlimit: String(limit),
      prop: 'extracts|info',
      exintro: '1',
      explaintext: '1',
      exsentences: '3',
      exlimit: 'max',
      inprop: 'url',
      format: 'json',
      origin: '*',
    }).toString();
    const res = await fetch(url, {
      headers: { 'User-Agent': 'concept-studio/0.1 (local prototype)' },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as {
      query?: { pages?: Record<string, { pageid: number; title: string; extract?: string; fullurl?: string; index?: number }> };
    };
    const pages = Object.values(data.query?.pages ?? {}).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    if (pages.length) {
      return pages.map((p) => ({
        id: `w${p.pageid}`,
        title: p.title,
        snippet: (p.extract ?? '').slice(0, 500),
        url: p.fullurl ?? `https://en.wikipedia.org/?curid=${p.pageid}`,
        origin: 'wikipedia' as const,
      }));
    }
  } catch (err) {
    console.warn('[tool_1] Wikipedia search failed, using offline corpus:', (err as Error).message);
  }
  return searchOffline(q, limit);
}

export function searchOffline(query: string, limit: number): Source[] {
  const terms = query.toLowerCase().split(/\W+/).filter((t) => t.length > 2);
  const scored = OFFLINE_CORPUS.map((doc) => {
    const hay = `${doc.title} ${doc.snippet}`.toLowerCase();
    return { doc, score: terms.reduce((s, t) => s + (hay.includes(t) ? 1 : 0), 0) };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map(({ doc }) => ({ ...doc, origin: 'offline' as const }));
}

function distance(a: number[], b: number[]): number {
  return Math.sqrt(a.reduce((s, v, i) => s + (v - (b[i] ?? 0)) ** 2, 0));
}

// P2 [tool_2 evaluate]: r7* + r8* → r9*
// diversity = mean distance to the other ideas (normalised to 0..1 across the set);
// novelty = the model_2 "novelty" attribute (dimension 0); score = 0.6*diversity + 0.4*novelty.
export function evaluateIdeas(vectors: IdeaVector[]): IdeaScore[] {
  const mean = vectors.map((v, i) => {
    const others = vectors.filter((_, j) => j !== i);
    return others.length ? others.reduce((s, o) => s + distance(v.values, o.values), 0) / others.length : 0;
  });
  const max = Math.max(...mean, 1e-9);
  return vectors.map((v, i) => {
    const diversity = mean[i] / max;
    const novelty = v.values[0] ?? 0;
    return { ideaId: v.ideaId, diversity, novelty, score: 0.6 * diversity + 0.4 * novelty };
  });
}

// P2 [tool_2 select]: r7* + r9* → r10*
// Greedy selection: start with the best-scoring idea, then repeatedly add the idea whose
// minimum distance to the already chosen ones (weighted with its score) is largest.
export function selectDiverse(vectors: IdeaVector[], scores: IdeaScore[], k = 4): string[] {
  if (!vectors.length) return [];
  const scoreOf = new Map(scores.map((s) => [s.ideaId, s.score]));
  const remaining = [...vectors];
  remaining.sort((a, b) => (scoreOf.get(b.ideaId) ?? 0) - (scoreOf.get(a.ideaId) ?? 0));
  const chosen = [remaining.shift()!];
  while (chosen.length < k && remaining.length) {
    let bestIdx = 0;
    let best = -Infinity;
    remaining.forEach((cand, idx) => {
      const minDist = Math.min(...chosen.map((c) => distance(c.values, cand.values)));
      const value = minDist * (0.5 + (scoreOf.get(cand.ideaId) ?? 0));
      if (value > best) {
        best = value;
        bestIdx = idx;
      }
    });
    chosen.push(remaining.splice(bestIdx, 1)[0]);
  }
  return chosen.map((c) => c.ideaId);
}
