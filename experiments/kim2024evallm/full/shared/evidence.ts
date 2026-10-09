// tool_1 extract support: evidence fragments must be verbatim spans of the output they cite.

const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();

/** Keep fragments that occur in `output` (whitespace/case-insensitive), deduplicated. */
export function validateEvidence(output: string, fragments: string[]): string[] {
  const hay = norm(output);
  const seen = new Set<string>();
  const kept: string[] = [];
  for (const raw of fragments) {
    const f = String(raw).replace(/^["'“”]+|["'“”]+$/g, '').trim();
    const n = norm(f);
    if (n.length < 2 || seen.has(n) || !hay.includes(n)) continue;
    seen.add(n);
    kept.push(f);
  }
  return kept;
}

export interface Span {
  start: number;
  end: number;
}

/** Locate fragments in the output text for highlighting (tool_1 translate → highlighted_outputs). */
export function findSpans(output: string, fragments: string[]): Span[] {
  const spans: Span[] = [];
  const lower = output.toLowerCase();
  for (const f of fragments) {
    const pattern = f
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('\\s+');
    if (!pattern) continue;
    const m = new RegExp(pattern).exec(lower);
    if (m) spans.push({ start: m.index, end: m.index + m[0].length });
  }
  spans.sort((a, b) => a.start - b.start);
  const merged: Span[] = [];
  for (const s of spans) {
    const last = merged[merged.length - 1];
    if (last && s.start <= last.end) last.end = Math.max(last.end, s.end);
    else merged.push({ ...s });
  }
  return merged;
}
