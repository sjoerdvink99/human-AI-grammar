// Client-side tool steps that react instantly to human selections.
import type { ImageItem } from '../../../shared/types';

/** Same phrase splitter as server/analysis.ts promptPhrases (kept in sync by tests). */
export function promptPhrases(prompt: string): string[] {
  const STOP = new Set(['a', 'an', 'the', 'of', 'and', 'with', 'in', 'on', 'by', 'at', 'to', 'for', 'is']);
  return prompt
    .toLowerCase()
    .split(/[,;|.()]+/)
    .map((p) => p.replace(/[^a-z0-9' -]/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((p) => p.length > 1 && p.split(' ').length <= 4 && !STOP.has(p));
}

export interface Details {
  /** local_keywords_1* with counts among the selected images */
  localKeywords: { text: string; count: number }[];
  /** keyword_image_relationships_1: rows = keywords, columns = image ids */
  relationships: { keyword: string; imageIds: string[] }[];
  /** guidance_scale_distribution_1 bins */
  cfgBins: { lo: number; hi: number; generated: number; retrieved: number }[];
}

// [tool compose] selected_images → result_details + local_keywords + keyword_image_relationships + guidance_scale_distribution
export function computeDetails(selected: ImageItem[], maxKeywords = 14): Details {
  const counts = new Map<string, Set<string>>();
  for (const img of selected) {
    for (const ph of new Set(promptPhrases(img.prompt))) {
      if (!counts.has(ph)) counts.set(ph, new Set());
      counts.get(ph)!.add(img.id);
    }
  }
  const localKeywords = [...counts.entries()]
    .map(([text, ids]) => ({ text, count: ids.size }))
    .sort((a, b) => b.count - a.count || a.text.localeCompare(b.text))
    .slice(0, maxKeywords);
  const relationships = localKeywords.map((k) => ({ keyword: k.text, imageIds: [...counts.get(k.text)!] }));
  return { localKeywords, relationships, cfgBins: cfgHistogram(selected) };
}

export function cfgHistogram(items: ImageItem[], binWidth = 2, max = 20) {
  const bins = [] as Details['cfgBins'];
  for (let lo = 0; lo < max; lo += binWidth) bins.push({ lo, hi: lo + binWidth, generated: 0, retrieved: 0 });
  for (const it of items) {
    const i = Math.min(bins.length - 1, Math.max(0, Math.floor(it.cfg / binWidth)));
    bins[i][it.source] += 1;
  }
  return bins;
}

/** [tool match] context_keywords → matching_prompt_spans: character ranges in a prompt. */
export function matchSpans(prompt: string, keywords: string[]): [number, number][] {
  const lower = prompt.toLowerCase();
  const spans: [number, number][] = [];
  for (const k of keywords) {
    if (!k) continue;
    const re = new RegExp(k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '[^a-z0-9]+'), 'g');
    let m;
    while ((m = re.exec(lower))) spans.push([m.index, m.index + m[0].length]);
  }
  spans.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const s of spans) {
    const last = merged[merged.length - 1];
    if (last && s[0] <= last[1]) last[1] = Math.max(last[1], s[1]);
    else merged.push([...s]);
  }
  return merged;
}

/** [tool match] inspected_keyword → matching_images */
export function matchKeyword(items: ImageItem[], keyword: string): string[] {
  return items.filter((i) => promptPhrases(i.prompt).includes(keyword)).map((i) => i.id);
}

export function histogram(values: number[], bins = 16) {
  if (!values.length) return { lo: 0, hi: 1, counts: [] as number[] };
  let lo = Math.min(...values);
  let hi = Math.max(...values);
  if (hi - lo < 1e-6) { lo -= 0.05; hi += 0.05; }
  const counts = new Array(bins).fill(0);
  for (const v of values) counts[Math.min(bins - 1, Math.floor(((v - lo) / (hi - lo)) * bins))]++;
  return { lo, hi, counts };
}

export const CLUSTER_COLORS = ['#4e79a7', '#f28e2b', '#59a14f', '#e15759', '#b07aa1', '#76b7b2', '#edc948', '#ff9da7', '#9c755f', '#bab0ac', '#86bcb6', '#d37295'];
