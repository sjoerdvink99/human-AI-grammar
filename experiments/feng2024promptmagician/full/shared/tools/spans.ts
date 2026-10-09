import { keywordRegex } from "./keywords";

/** [tool match] context_keywords* + prompt -> matching_prompt_spans* ([start, end) character ranges, merged). */
export function findSpans(prompt: string, keywords: string[]): [number, number][] {
  const spans: [number, number][] = [];
  for (const k of keywords) {
    const re = keywordRegex(k);
    let m: RegExpExecArray | null;
    while ((m = re.exec(prompt))) {
      spans.push([m.index, m.index + m[0].length]);
      if (m[0].length === 0) re.lastIndex++;
    }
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
